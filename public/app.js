const cardsNode = document.getElementById("metricCards");
const trendNode = document.getElementById("trendChart");
const reportNode = document.getElementById("reportList");
const integrationStatusNode = document.getElementById("integrationStatus");
const toastNode = document.getElementById("toast");

const auth = {
  sessionId: localStorage.getItem('sessionId'),
  userId: localStorage.getItem('userId'),
  activeProfileId: localStorage.getItem('activeProfileId') || localStorage.getItem('userId'),
  name: localStorage.getItem('userName'),
  isAdmin: localStorage.getItem('isAdmin') === 'true'
};

function setSession(sessionId, userId, name, isAdmin) {
  auth.sessionId = sessionId;
  auth.userId = userId;
  auth.activeProfileId = userId;
  auth.name = name;
  auth.isAdmin = isAdmin;
  localStorage.setItem('sessionId', sessionId);
  localStorage.setItem('userId', userId);
  localStorage.setItem('activeProfileId', userId);
  localStorage.setItem('userName', name);
  localStorage.setItem('isAdmin', String(isAdmin));
}

function updateSessionProfile({ name, isAdmin } = {}) {
  if (typeof name === "string") {
    auth.name = name;
    localStorage.setItem("userName", name);
  }

  if (typeof isAdmin === "boolean") {
    auth.isAdmin = isAdmin;
    localStorage.setItem("isAdmin", String(isAdmin));
  }
}

function clearSession() {
  auth.sessionId = null;
  auth.userId = null;
  auth.activeProfileId = null;
  auth.name = null;
  auth.isAdmin = false;
  localStorage.removeItem('sessionId');
  localStorage.removeItem('userId');
  localStorage.removeItem('activeProfileId');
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
  if (auth.activeProfileId && auth.activeProfileId !== auth.userId) {
    headers['x-profile-id'] = auth.activeProfileId;
  }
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

function replaceWithMessage(container, message, tagName = "p") {
  if (!container) return;
  const node = document.createElement(tagName);
  node.className = "small-text";
  node.textContent = message;
  container.replaceChildren(node);
}

function setAppShellVisible(visible) {
  const shell = document.querySelector("main.container");
  if (!shell) return;
  shell.style.display = "";
  shell.classList.toggle("app-shell-hidden", !visible);
}

function setFocusedPanel(panelId = null) {
  document.querySelectorAll(".container > section").forEach((section) => {
    const defaultHidden = section.dataset.defaultHidden === "true";
    const visible = panelId ? section.id === panelId : !defaultHidden;
    section.classList.toggle("flow-hidden", !visible);
  });
}

function handleLoginSuccess(data) {
  setSession(data.sessionId, data.userId, data.name, data.isAdmin);
  hideLoginScreen();
  document.getElementById("onboardingScreen")?.classList.add("hidden");
  setAppShellVisible(true);
  setFocusedPanel(null);
  void showDashboard();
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

  const fragment = document.createDocumentFragment();

  metrics.forEach((item, index) => {
    const article = document.createElement("article");
    article.className = "card";
    article.style.setProperty("--i", String(index));

    const label = document.createElement("div");
    label.className = "metric-label";
    label.textContent = item.label;

    const value = document.createElement("div");
    value.className = "metric-value";
    value.textContent = item.value;

    article.append(label, value);
    fragment.appendChild(article);
  });

  cardsNode.replaceChildren(fragment);
}

function renderTrend(trend = []) {
  if (!trendNode) return;

  if (!Array.isArray(trend) || trend.length === 0) {
    replaceWithMessage(trendNode, "No trend yet. Upload a report or run a sync.");
    return;
  }

  const maxValue = Math.max(...trend.map((item) => Number(item.steps || 0)), 1);
  const fragment = document.createDocumentFragment();

  trend.forEach((item, index) => {
    const height = Math.max(8, Math.round((Number(item.steps || 0) / maxValue) * 130));
    const dayLabel = new Date(item.date).toLocaleDateString(undefined, { weekday: "short" });

    const bar = document.createElement("div");
    bar.className = "trend-bar";
    bar.title = `${item.steps || 0} steps • ${item.calories || 0} cal`;

    const fill = document.createElement("div");
    fill.className = "trend-fill";
    fill.style.setProperty("--i", String(index));
    fill.dataset.height = String(height);

    const label = document.createElement("div");
    label.className = "trend-label";
    label.textContent = dayLabel;

    bar.append(fill, label);
    fragment.appendChild(bar);
  });

  trendNode.replaceChildren(fragment);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      trendNode.querySelectorAll('.trend-fill').forEach(el => {
        el.style.height = `${el.dataset.height}px`;
      });
    });
  });
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

function summarizeExtractedMetrics(report) {
  const analysis = report?.analysis || {};
  const metrics = analysis.metrics || {};
  const readings = Array.isArray(analysis.readings) ? analysis.readings : [];
  const parts = [];

  if (readings.length > 0) {
    parts.push(`${readings.length} lab reading${readings.length === 1 ? "" : "s"}`);
    const outOfRange = readings.filter((r) => {
      const { value, range } = r;
      if (typeof value !== "number" || !range) return false;
      return (typeof range.low === "number" && value < range.low) || (typeof range.high === "number" && value > range.high);
    });
    if (outOfRange.length > 0) {
      parts.push(`${outOfRange.length} outside printed range`);
    }
  }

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

// Report files need the session header, so fetch them and open a blob URL
// instead of letting the browser follow a bare link.
async function openReportFile(reportPath) {
  const viewer = window.open("", "_blank");
  try {
    const res = await fetch(reportPath, { headers: { 'x-session-id': auth.sessionId || '' } });
    if (!res.ok) throw new Error(res.status === 401 ? 'Session expired' : 'Could not open report');
    const url = URL.createObjectURL(await res.blob());
    if (viewer) {
      viewer.location.href = url;
    } else {
      window.location.href = url;
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    if (viewer) viewer.close();
    showToast(error.message, "error");
  }
}

function renderReports(reports = []) {
  if (!reportNode) return;

  if (!reports.length) {
    replaceWithMessage(reportNode, "No reports uploaded yet.", "li");
    return;
  }

  const fragment = document.createDocumentFragment();

  reports.forEach((report) => {
    const item = document.createElement("li");
    item.className = "report-item";

    const details = document.createElement("div");

    const title = document.createElement("strong");
    title.textContent = report.originalName || "Untitled report";

    const meta = document.createElement("span");
    meta.className = "small-text";
    meta.textContent = `${new Date(report.uploadedAt).toLocaleString()} • ${formatBytes(report.size)}`;

    const metrics = document.createElement("span");
    metrics.className = "small-text";
    metrics.textContent = summarizeExtractedMetrics(report);

    details.append(
      title,
      document.createElement("br"),
      meta,
      document.createElement("br"),
      metrics
    );

    const link = document.createElement("a");
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "View";
    link.href = typeof report.path === "string" && report.path ? report.path : "#";
    link.addEventListener("click", (event) => {
      event.preventDefault();
      if (report.path) void openReportFile(report.path);
    });

    item.append(details, link);
    fragment.appendChild(item);
  });

  reportNode.replaceChildren(fragment);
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

async function refreshProfiles() {
  const profileSwitcher = document.getElementById("profileSwitcher");
  if (!profileSwitcher) return;
  try {
    const { profiles } = await api("/api/profiles");
    profileSwitcher.innerHTML = "";
    for (const p of profiles) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.isSelf ? `${p.name} (Me)` : `${p.name}${p.relationship ? ` (${p.relationship})` : ""}`;
      if (p.id === (auth.activeProfileId || auth.userId)) {
        opt.selected = true;
      }
      profileSwitcher.appendChild(opt);
    }
    const currentNameEl = document.getElementById("userName");
    const activeP = profiles.find((p) => p.id === (auth.activeProfileId || auth.userId));
    if (currentNameEl && activeP) {
      currentNameEl.textContent = activeP.name;
    }
  } catch (err) {
    console.warn("Could not load profiles:", err?.message);
  }
}

async function showDashboard() {
  setAppShellVisible(true);
  setFocusedPanel(null);
  await refreshProfiles();
  if (typeof window.renderHeader === "function") {
    window.renderHeader(auth.name, auth.isAdmin);
  }
  const data = await api("/api/dashboard");
  renderCards(data.summary);
  renderTrend(data.trend);
  try {
    const reportsView = await import("./src/reportsView.js");
    reportsView.renderReports(document, reportNode, data.reports, {
      onOpenReport: openReportFile,
      onDeleteReport: (report) => {
        const deleteAction = async () => {
          await api(`/api/reports/${encodeURIComponent(report.id)}`, { method: "DELETE" });
          await showDashboard();
          showToast("Report deleted");
        };
        if (typeof window.showDestructiveConfirmModal === "function") {
          window.showDestructiveConfirmModal({
            title: "Delete Medical Report",
            message: `Are you sure you want to delete "${report.originalName || "this report"}"? This permanently removes the document and its extracted metrics.`,
            confirmText: "Delete Report",
            onConfirm: deleteAction
          });
        } else if (confirm(`Delete report "${report.originalName || "this report"}"?`)) {
          void deleteAction();
        }
      }
    });
  } catch {
    renderReports(data.reports);
  }
  renderIntegrationStatus(data.integrations);
  hydrateSyncForms(data.integrations);
  try {
    const trends = await import("./src/trends.js");
    await trends.initTrends(document, api);
  } catch (error) {
    console.warn("Trend view unavailable:", error.message);
  }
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

      const count = Number(payload?.report?.analysis?.readingCount || payload?.report?.analysis?.metricCount || 0);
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

const profileSwitcher = document.getElementById("profileSwitcher");
if (profileSwitcher) {
  profileSwitcher.addEventListener("change", async () => {
    auth.activeProfileId = profileSwitcher.value;
    localStorage.setItem("activeProfileId", auth.activeProfileId);
    await showDashboard();
    const selText = profileSwitcher.options[profileSwitcher.selectedIndex]?.text || "";
    showToast(`Switched profile to ${selText}`);
  });
}

const familyProfilesBtn = document.getElementById("familyProfilesBtn");
const closeFamilyProfilesBtn = document.getElementById("closeFamilyProfilesBtn");
const familyProfilesPanel = document.getElementById("familyProfilesPanel");
const familyProfilesList = document.getElementById("familyProfilesList");
const addFamilyProfileForm = document.getElementById("addFamilyProfileForm");

async function renderFamilyProfilesList() {
  if (!familyProfilesList) return;
  try {
    const { profiles } = await api("/api/profiles");
    familyProfilesList.innerHTML = "";
    const nonSelf = profiles.filter((p) => !p.isSelf);
    if (!nonSelf.length) {
      familyProfilesList.innerHTML = "<p class='small-text'>No family profiles yet. Add one below.</p>";
      return;
    }
    for (const p of nonSelf) {
      const item = document.createElement("div");
      item.className = "user-item";
      item.style.display = "flex";
      item.style.justifyContent = "space-between";
      item.style.alignItems = "center";
      item.style.padding = "8px 12px";
      item.style.border = "1px solid var(--border)";
      item.style.borderRadius = "8px";
      item.style.marginBottom = "8px";

      const meta = document.createElement("div");
      meta.className = "user-meta";
      const nameEl = document.createElement("div");
      nameEl.className = "user-item-name";
      nameEl.style.fontWeight = "600";
      nameEl.textContent = p.name;
      const subEl = document.createElement("div");
      subEl.className = "user-item-sub";
      subEl.style.fontSize = "0.8rem";
      subEl.style.color = "var(--text-secondary)";
      subEl.textContent = p.relationship || "Family Member";
      meta.appendChild(nameEl);
      meta.appendChild(subEl);

      const delBtn = document.createElement("button");
      delBtn.className = "btn-secondary btn-sm";
      delBtn.style.padding = "2px 8px";
      delBtn.style.fontSize = "0.75rem";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => {
        const deleteProfile = async () => {
          await api(`/api/profiles/${encodeURIComponent(p.id)}`, { method: "DELETE" });
          if (auth.activeProfileId === p.id) {
            auth.activeProfileId = auth.userId;
            localStorage.setItem("activeProfileId", auth.userId);
          }
          await renderFamilyProfilesList();
          await refreshProfiles();
          await showDashboard();
          showToast(`Deleted ${p.name}`);
        };

        if (typeof window.showDestructiveConfirmModal === "function") {
          window.showDestructiveConfirmModal({
            title: "Delete Family Profile",
            message: `Delete profile for ${p.name}? This will remove their records. This action cannot be undone.`,
            confirmText: "Delete Profile",
            onConfirm: deleteProfile
          });
        } else if (confirm(`Delete profile for ${p.name}? This will remove their records.`)) {
          void deleteProfile();
        }
      });

      item.appendChild(meta);
      item.appendChild(delBtn);
      familyProfilesList.appendChild(item);
    }
  } catch (err) {
    familyProfilesList.innerHTML = `<p class='small-text'>Error: ${err.message}</p>`;
  }
}

if (familyProfilesBtn && familyProfilesPanel) {
  familyProfilesBtn.addEventListener("click", () => {
    familyProfilesPanel.classList.remove("flow-hidden");
    familyProfilesPanel.dataset.defaultHidden = "false";
    renderFamilyProfilesList();
  });
}

if (closeFamilyProfilesBtn && familyProfilesPanel) {
  closeFamilyProfilesBtn.addEventListener("click", () => {
    familyProfilesPanel.classList.add("flow-hidden");
    familyProfilesPanel.dataset.defaultHidden = "true";
  });
}

if (addFamilyProfileForm) {
  addFamilyProfileForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(addFamilyProfileForm);
    const name = fd.get("name")?.trim();
    const relationship = fd.get("relationship")?.trim();
    if (!name) return;
    try {
      await api("/api/profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, relationship })
      });
      addFamilyProfileForm.reset();
      await renderFamilyProfilesList();
      await refreshProfiles();
      showToast(`Added profile for ${name}`);
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

const bulkImportForm = document.getElementById("bulkImportForm");
const bulkImportBtn = document.getElementById("bulkImportBtn");
const bulkImportStatus = document.getElementById("bulkImportStatus");

if (bulkImportForm) {
  bulkImportForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(bulkImportForm);
    const folderPath = fd.get("folderPath")?.trim();
    if (!folderPath) return;

    try {
      setLoading(bulkImportBtn, true);
      if (bulkImportStatus) bulkImportStatus.textContent = "Scanning and importing reports...";
      const res = await api("/api/reports/bulk-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath })
      });
      const msg = `Bulk import complete: ${res.totalImported} imported, ${res.totalSkipped} duplicates skipped, ${res.totalUnreadable} unreadable.`;
      if (bulkImportStatus) {
        bulkImportStatus.textContent = msg;
        if (res.unreadable?.length) {
          const list = res.unreadable.map((u) => `${u.file} (${u.reason})`).join(", ");
          bulkImportStatus.textContent += ` Unreadable: ${list}`;
        }
      }
      showToast(msg);
      await showDashboard();
    } catch (err) {
      if (bulkImportStatus) bulkImportStatus.textContent = `Error: ${err.message}`;
      showToast(err.message, "error");
    } finally {
      setLoading(bulkImportBtn, false);
    }
  });
}

window.api = api;
window.showDashboard = showDashboard;
window.showToast = showToast;
window.handleLoginSuccess = handleLoginSuccess;
window.setAppShellVisible = setAppShellVisible;
window.setFocusedPanel = setFocusedPanel;
window.updateSessionProfile = updateSessionProfile;

async function initApp() {
  const [loginModule, onboardingModule, headerModule, insightsModule] = await Promise.all([
    import('./src/login.js').catch(() => ({})),
    import('./src/onboarding.js').catch(() => ({})),
    import('./src/header.js').catch(() => ({})),
    import('./src/insights.js').catch(() => ({}))
  ]);

  if (loginModule) {
    window.showLoginScreen = loginModule.showLoginScreen;
    loginModule.initLoginEvents();
    loginModule.setLoginHandlers?.({ onLoginSuccess: handleLoginSuccess });
  }

  if (onboardingModule) {
    window.showOnboarding = onboardingModule.showOnboarding;
    onboardingModule.initOnboardingEvents();
  }

  if (headerModule) {
    window.renderHeader = headerModule.renderHeader;
    headerModule.initHeaderEvents();
  }

  if (insightsModule) {
    insightsModule.initInsightsEvents?.();
  }

  try {
    const res = await fetch('/api/setup/status');
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.hasUsers === false) {
        if (typeof window.showOnboarding === 'function') {
          setAppShellVisible(false);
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
        handleLoginSuccess(data);
        return;
      }
    } catch {}
  }

  if (typeof window.showLoginScreen === 'function') {
    window.showLoginScreen();
  }
}

// Screens and sections hidden with these classes only fade out, so they stay
// focusable and readable by screen readers. Keep them inert while hidden.
const HIDDEN_CLASSES = ['hidden', 'app-shell-hidden'];

function syncHiddenInert(root = document.body) {
  const apply = (el) => {
    el.inert = HIDDEN_CLASSES.some((name) => el.classList.contains(name));
  };
  root.querySelectorAll(HIDDEN_CLASSES.map((name) => `.${name}`).join(',')).forEach(apply);
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.target instanceof HTMLElement) apply(mutation.target);
    }
  }).observe(root, { attributes: true, attributeFilter: ['class'], subtree: true });
}

document.addEventListener('DOMContentLoaded', () => {
  syncHiddenInert();
  initApp();
});
