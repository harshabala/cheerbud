const cardsNode = document.getElementById("metricCards");
const trendNode = document.getElementById("trendChart");
const reportNode = document.getElementById("reportList");
const integrationStatusNode = document.getElementById("integrationStatus");
const toastNode = document.getElementById("toast");

function showToast(message, type = "success") {
  if (!toastNode) return;
  toastNode.textContent = message;
  toastNode.className = `toast ${type}`;
  setTimeout(() => {
    toastNode.className = "toast hidden";
  }, 3200);
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }

  return payload;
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

async function loadDashboard() {
  const data = await requestJson("/api/dashboard");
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
      await loadDashboard();
      showToast("Dashboard refreshed");
    } catch (error) {
      showToast(error.message, "error");
    }
  });
}

const uploadForm = document.getElementById("uploadForm");
if (uploadForm) {
  uploadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const formData = new FormData(formEl);

    try {
      const payload = await fetch("/api/reports/upload", {
        method: "POST",
        body: formData
      }).then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          throw new Error(body.error || "Upload failed");
        }
        return body;
      });

      formEl.reset();
      await loadDashboard();

      const count = Number(payload?.report?.analysis?.metricCount || 0);
      if (count > 0) {
        showToast(`Report uploaded. Detected ${count} health metric(s).`);
      } else {
        showToast("Report uploaded. No metrics detected; add notes for better extraction.", "error");
      }
    } catch (error) {
      showToast(error.message, "error");
    }
  });
}

const googleFitForm = document.getElementById("googleFitForm");
if (googleFitForm) {
  googleFitForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);

    try {
      const payload = await requestJson("/api/integrations/google-fit/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: form.get("accessToken") })
      });

      await loadDashboard();
      showToast(payload.warning || "Google Fit sync complete");
    } catch (error) {
      showToast(error.message, "error");
    }
  });
}

const appleHealthForm = document.getElementById("appleHealthForm");
if (appleHealthForm) {
  appleHealthForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);

    try {
      const payload = await requestJson("/api/integrations/apple-health/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bridgeUrl: form.get("bridgeUrl"),
          apiKey: form.get("apiKey")
        })
      });

      await loadDashboard();
      showToast(payload.warning || "Apple Health sync complete");
    } catch (error) {
      showToast(error.message, "error");
    }
  });
}

loadDashboard().catch((error) => {
  showToast(error.message, "error");
});
