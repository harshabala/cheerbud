const cardsNode = document.getElementById("metricCards");
const trendNode = document.getElementById("trendChart");
const reportNode = document.getElementById("reportList");
const integrationStatusNode = document.getElementById("integrationStatus");
const toastNode = document.getElementById("toast");

const auth = {
  sessionId: localStorage.getItem('sessionId'),
  userId: localStorage.getItem('userId'),
  name: localStorage.getItem('userName'),
  isAdmin: localStorage.getItem('isAdmin') === 'true'
};

function setSession(sessionId, userId, name, isAdmin) {
  auth.sessionId = sessionId;
  auth.userId = userId;
  auth.name = name;
  auth.isAdmin = isAdmin;
  localStorage.setItem('sessionId', sessionId);
  localStorage.setItem('userId', userId);
  localStorage.setItem('userName', name);
  localStorage.setItem('isAdmin', String(isAdmin));
}

function clearSession() {
  auth.sessionId = null;
  auth.userId = null;
  auth.name = null;
  auth.isAdmin = false;
  localStorage.removeItem('sessionId');
  localStorage.removeItem('userId');
  localStorage.removeItem('userName');
  localStorage.removeItem('isAdmin');
}

function hideLoginScreen() {
  const loginScreen = document.getElementById('loginScreen');
  if (loginScreen) loginScreen.classList.add('hidden');
}

async function api(url, options = {}) {
  const headers = { ...options.headers };
  if (auth.sessionId) headers['x-session-id'] = auth.sessionId;
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    clearSession();
    if (typeof window.showLoginScreen === 'function') window.showLoginScreen();
    throw new Error(data.error || 'Session expired');
  }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function setLoading(button, loading) {
  if (!button) return;
  if (loading) {
    button.dataset.originalText = button.textContent;
    button.textContent = 'Loading...';
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
  }
}

function showToast(message, type = "success") {
  if (!toastNode) return;
  toastNode.textContent = message;
  toastNode.className = `toast ${type}`;
  setTimeout(() => {
    toastNode.className = "toast hidden";
  }, 3200);
}

function formatValue(value, suffix = "") {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "number") return `${value.toLocaleString()}${suffix}`;
  return `${value}${suffix}`;
}

function renderCards(summary = {}) {
  if (!cardsNode) return;

  const metrics = [
    { label: "Reports Uploaded", value: formatValue(summary.reportsUploaded) },
    { label: "Parsed Reports", value: formatValue(summary.parsedReports) },
    { label: "Steps (7 days)", value: formatValue(summary.steps7d) },
    { label: "Calories (7 days)", value: formatValue(summary.calories7d) },
    { label: "Avg Sleep (hrs)", value: formatValue(Number(summary.sleepAvgHours || 0).toFixed(1)) },
    { label: "Avg Heart Rate", value: formatValue(summary.avgHeartRateBpm, " bpm") },
    { label: "Latest Glucose", value: formatValue(summary.latestGlucoseMgDl, " mg/dL") },
    {
      label: "Latest Weight / BP",
      value: `${formatValue(summary.latestWeightKg, " kg")} • ${formatValue(summary.latestBloodPressure)}`
    }
  ];

  cardsNode.innerHTML = metrics
    .map(
      (item) => `
        <article class="card">
          <div class="metric-label">${item.label}</div>
          <div class="metric-value">${item.value}</div>
        </article>
      `
    )
    .join("");
}

function renderTrend(trend = []) {
  if (!trendNode) return;

  if (!Array.isArray(trend) || trend.length === 0) {
    trendNode.innerHTML = `<p class="small-text">No trend yet. Upload a report or run a sync.</p>`;
    return;
  }

  const maxValue = Math.max(...trend.map((item) => Number(item.steps || 0)), 1);

  trendNode.innerHTML = trend
    .map((item) => {
      const height = Math.max(8, Math.round((Number(item.steps || 0) / maxValue) * 130));
      const dayLabel = new Date(item.date).toLocaleDateString(undefined, { weekday: "short" });
      return `
        <div class="trend-bar" title="${item.steps || 0} steps • ${item.calories || 0} cal">
          <div class="trend-fill" style="height:${height}px"></div>
          <div class="trend-label">${dayLabel}</div>
        </div>
      `;
    })
    .join("");
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

function summarizeExtractedMetrics(report) {
  const metrics = report?.analysis?.metrics || {};
  const parts = [];

  if (metrics.steps) parts.push(`Steps: ${metrics.steps}`);
  if (metrics.calories) parts.push(`Calories: ${metrics.calories}`);
  if (metrics.sleepHours) parts.push(`Sleep: ${metrics.sleepHours}h`);
  if (metrics.heartRateBpm) parts.push(`HR: ${metrics.heartRateBpm} bpm`);
  if (metrics.glucoseMgDl) parts.push(`Glucose: ${metrics.glucoseMgDl} mg/dL`);
  if (metrics.weightKg) parts.push(`Weight: ${metrics.weightKg} kg`);
  if (metrics.bloodPressure) {
    parts.push(`BP: ${metrics.bloodPressure.systolic}/${metrics.bloodPressure.diastolic}`);
  }

  if (!parts.length) return "No health metrics detected yet.";
  return parts.join(" | ");
}

function renderReports(reports = []) {
  if (!reportNode) return;

  if (!reports.length) {
    reportNode.innerHTML = `<li class="small-text">No reports uploaded yet.</li>`;
    return;
  }

  reportNode.innerHTML = reports
    .map(
      (report) => `
        <li class="report-item">
          <div>
            <strong>${report.originalName}</strong><br />
            <span class="small-text">${new Date(report.uploadedAt).toLocaleString()} • ${formatBytes(report.size)}</span><br />
            <span class="small-text">${summarizeExtractedMetrics(report)}</span>
          </div>
          <a href="${report.path}" target="_blank" rel="noreferrer">View</a>
        </li>
      `
    )
    .join("");
}

function renderIntegrationStatus(integrations = {}) {
  if (!integrationStatusNode) return;

  const lines = [
    ["Google Fit", integrations.googleFit],
    ["Apple Health", integrations.appleHealth]
  ].map(([label, value]) => {
    const status = value?.connected ? "Connected" : "Not connected";
    const mode = value?.syncMode ? ` via ${value.syncMode}` : "";
    const lastSync = value?.lastSync ? new Date(value.lastSync).toLocaleString() : "-";
    return `${label}: ${status}${mode} (Last sync: ${lastSync})`;
  });

  integrationStatusNode.textContent = lines.join(" | ");
}

function hydrateSyncForms(integrations = {}) {
  const googleForm = document.getElementById("googleFitForm");
  const appleForm = document.getElementById("appleHealthForm");

  if (googleForm && integrations.googleFit?.settings?.hasAccessToken) {
    const input = googleForm.querySelector("input[name='accessToken']");
    if (input && !input.value) input.placeholder = "Saved token configured";
  }

  if (appleForm && integrations.appleHealth?.settings?.bridgeUrl) {
    const bridgeInput = appleForm.querySelector("input[name='bridgeUrl']");
    if (bridgeInput && !bridgeInput.value) {
      bridgeInput.value = integrations.appleHealth.settings.bridgeUrl;
    }
  }
}

async function showDashboard() {
  renderHeader(auth.name, auth.isAdmin);
  const data = await api("/api/dashboard");
  renderCards(data.summary);
  renderTrend(data.trend);
  renderReports(data.reports);
  renderIntegrationStatus(data.integrations);
  hydrateSyncForms(data.integrations);
}

const refreshBtn = document.getElementById("refreshDashboard");
if (refreshBtn) {
  refreshBtn.addEventListener("click", async () => {
    try {
      setLoading(refreshBtn, true);
      await showDashboard();
      showToast("Dashboard refreshed");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setLoading(refreshBtn, false);
    }
  });
}

const uploadForm = document.getElementById("uploadForm");
if (uploadForm) {
  uploadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const formData = new FormData(formEl);
    const submitBtn = formEl.querySelector('button[type="submit"]');

    try {
      setLoading(submitBtn, true);
      const payload = await api("/api/reports/upload", {
        method: "POST",
        body: formData
      });

      formEl.reset();
      await showDashboard();

      const count = Number(payload?.report?.analysis?.metricCount || 0);
      if (count > 0) {
        showToast(`Report uploaded. Detected ${count} health metric(s).`);
      } else {
        showToast("Report uploaded. No metrics detected; add notes for better extraction.", "error");
      }
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setLoading(submitBtn, false);
    }
  });
}

const googleFitForm = document.getElementById("googleFitForm");
if (googleFitForm) {
  googleFitForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const submitBtn = formEl.querySelector('button[type="submit"]');

    try {
      setLoading(submitBtn, true);
      const payload = await api("/api/integrations/google-fit/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: form.get("accessToken") })
      });

      await showDashboard();
      showToast(payload.warning || "Google Fit sync complete");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setLoading(submitBtn, false);
    }
  });
}

const appleHealthForm = document.getElementById("appleHealthForm");
if (appleHealthForm) {
  appleHealthForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const submitBtn = formEl.querySelector('button[type="submit"]');

    try {
      setLoading(submitBtn, true);
      const payload = await api("/api/integrations/apple-health/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bridgeUrl: form.get("bridgeUrl"),
          apiKey: form.get("apiKey")
        })
      });

      await showDashboard();
      showToast(payload.warning || "Apple Health sync complete");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setLoading(submitBtn, false);
    }
  });
}

window.showDashboard = showDashboard;
window.showToast = showToast;

async function initApp() {
  const [loginModule, onboardingModule, headerModule] = await Promise.all([
    import('./src/login.js').catch(() => ({})),
    import('./src/onboarding.js').catch(() => ({})),
    import('./src/header.js').catch(() => ({}))
  ]);

  if (loginModule) {
    window.showLoginScreen = loginModule.showLoginScreen;
    loginModule.initLoginEvents();
    loginModule.onLoginSuccess = (data) => {
      setSession(data.sessionId, data.userId, data.name, data.isAdmin);
      hideLoginScreen();
      showDashboard();
    };
  }

  if (onboardingModule) {
    window.showOnboarding = onboardingModule.showOnboarding;
    onboardingModule.initOnboardingEvents();
  }

  if (headerModule) {
    window.renderHeader = headerModule.renderHeader;
    headerModule.initHeaderEvents();
  }

  try {
    const res = await fetch('/api/users');
    if (res.ok) {
      const data = await res.json();
      if (!data.users || data.users.length === 0) {
        if (typeof window.showOnboarding === 'function') {
          window.showOnboarding();
        }
        return;
      }
    }
  } catch {}

  const sessionId = localStorage.getItem('sessionId');
  if (sessionId) {
    try {
      const res = await fetch('/api/auth/session', {
        headers: { 'x-session-id': sessionId }
      });
      if (res.ok) {
        const data = await res.json();
        auth.sessionId = data.sessionId;
        auth.userId = data.userId;
        auth.name = data.name;
        auth.isAdmin = data.isAdmin;
        window.showDashboard();
        return;
      }
    } catch {}
  }

  if (typeof window.showLoginScreen === 'function') {
    window.showLoginScreen();
  }
}

document.addEventListener('DOMContentLoaded', initApp);
