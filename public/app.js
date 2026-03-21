const cardsNode = document.getElementById("metricCards");
const trendNode = document.getElementById("trendChart");
const reportNode = document.getElementById("reportList");
const integrationStatusNode = document.getElementById("integrationStatus");
const toastNode = document.getElementById("toast");

function showToast(message, type = "success") {
  toastNode.textContent = message;
  toastNode.className = `toast ${type}`;
  setTimeout(() => {
    toastNode.className = "toast hidden";
  }, 2800);
}

// Check for OAuth redirect query params
(function handleOAuthRedirect() {
  const params = new URLSearchParams(window.location.search);
  if (params.has("googleFitConnected")) {
    showToast("Google Fit connected successfully");
  } else if (params.has("googleFitError")) {
    const error = params.get("googleFitError");
    showToast(`Google Fit connection failed: ${error}`, "error");
  }
  if (params.has("googleFitConnected") || params.has("googleFitError")) {
    window.history.replaceState({}, "", window.location.pathname);
  }
})();

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const payload = await response.json();

  if (!response.ok || payload.success === false) {
    throw new Error(payload.error || "Request failed");
  }

  return payload.data;
}

function renderCards(summary) {
  const metrics = [
    { label: "Reports Uploaded", value: summary.reportsUploaded },
    { label: "Steps (7 days)", value: summary.steps7d.toLocaleString() },
    { label: "Calories (7 days)", value: summary.calories7d.toLocaleString() },
    { label: "Avg Sleep (hrs)", value: Number(summary.sleepAvgHours || 0).toFixed(1) }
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
  if (!Array.isArray(trend) || trend.length === 0) {
    trendNode.innerHTML = `<p class="small-text">No synced trend data yet. Connect an integration and sync.</p>`;
    return;
  }

  const maxValue = Math.max(...trend.map((item) => Number(item.steps || 0)), 1);

  trendNode.innerHTML = trend
    .map((item) => {
      const height = Math.max(8, Math.round((Number(item.steps || 0) / maxValue) * 130));
      const dayLabel = new Date(item.date).toLocaleDateString(undefined, { weekday: "short" });
      return `
        <div class="trend-bar" title="${item.steps || 0} steps">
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

function renderReports(reports = []) {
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
            <span class="small-text">${new Date(report.uploadedAt).toLocaleString()} • ${formatBytes(report.size)}</span>
          </div>
          <a href="${report.path}" target="_blank" rel="noreferrer">View</a>
        </li>
      `
    )
    .join("");
}

function renderGoogleFitSection(integrations) {
  const gf = integrations.googleFit;
  const statusNode = document.getElementById("googleFitStatus");
  const actionsNode = document.getElementById("googleFitActions");

  if (gf?.connected) {
    const lastSync = gf.lastSync ? new Date(gf.lastSync).toLocaleString() : "Never";
    statusNode.textContent = `Connected — last synced: ${lastSync}`;
    actionsNode.innerHTML = `
      <button id="googleFitSync" class="btn-primary" style="margin-right:8px">Sync Now</button>
      <button id="googleFitDisconnect" class="btn-secondary">Disconnect</button>
    `;

    document.getElementById("googleFitSync").addEventListener("click", async () => {
      try {
        await requestJson("/api/integrations/google-fit/sync", { method: "POST" });
        await loadDashboard();
        showToast("Google Fit synced");
      } catch (error) {
        showToast(error.message, "error");
      }
    });

    document.getElementById("googleFitDisconnect").addEventListener("click", async () => {
      try {
        await requestJson("/api/integrations/google-fit/disconnect", { method: "POST" });
        await loadDashboard();
        showToast("Google Fit disconnected");
      } catch (error) {
        showToast(error.message, "error");
      }
    });
  } else {
    statusNode.textContent = "Not connected";
    actionsNode.innerHTML = `<a href="/api/integrations/google-fit/auth" class="btn-primary" style="display:inline-block;text-decoration:none;text-align:center">Connect Google Fit</a>`;
  }
}

function renderAppleHealthSection(integrations) {
  const ah = integrations.appleHealth;
  const statusNode = document.getElementById("appleHealthStatus");

  if (ah?.connected) {
    const lastSync = ah.lastSync ? new Date(ah.lastSync).toLocaleString() : "Never";
    statusNode.textContent = `Connected — last synced: ${lastSync}`;
  } else {
    statusNode.textContent = "Not connected — use the iOS Shortcut below to sync data";
  }
}

function renderIntegrationStatus(integrations) {
  renderGoogleFitSection(integrations);
  renderAppleHealthSection(integrations);

  const lines = [
    ["Google Fit", integrations.googleFit],
    ["Apple Health", integrations.appleHealth]
  ].map(([label, value]) => {
    const status = value?.connected ? "Connected" : "Not connected";
    const lastSync = value?.lastSync ? new Date(value.lastSync).toLocaleString() : "-";
    return `${label}: ${status} (Last sync: ${lastSync})`;
  });

  integrationStatusNode.textContent = lines.join(" | ");
}

async function loadDashboard() {
  const data = await requestJson("/api/dashboard");
  renderCards(data.summary);
  renderTrend(data.trend);
  renderReports(data.reports);
  renderIntegrationStatus(data.integrations);
}

document.getElementById("refreshDashboard").addEventListener("click", async () => {
  try {
    await loadDashboard();
    showToast("Dashboard refreshed");
  } catch (error) {
    showToast(error.message, "error");
  }
});

document.getElementById("uploadForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const formData = new FormData(event.currentTarget);

  try {
    const response = await fetch("/api/reports/upload", {
      method: "POST",
      body: formData,
    });
    const payload = await response.json();
    if (!response.ok || payload.success === false) {
      throw new Error(payload.error || "Upload failed");
    }

    event.currentTarget.reset();
    await loadDashboard();
    showToast("Report uploaded successfully");
  } catch (error) {
    showToast(error.message, "error");
  }
});

loadDashboard().catch((error) => {
  showToast(error.message, "error");
});
