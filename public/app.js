const { invoke } = window.__TAURI__.core;
const { open: openDialog } = window.__TAURI__.dialog;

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

// ── Rendering ────────────────────────────────────────────────────────

function renderCards(summary) {
  const metrics = [
    { label: "Reports Uploaded", value: summary.reportsUploaded },
    { label: "Steps (7 days)", value: (summary.steps7d || 0).toLocaleString() },
    { label: "Calories (7 days)", value: (summary.calories7d || 0).toLocaleString() },
    { label: "Avg Sleep (hrs)", value: Number(summary.sleepAvgHours || 0).toFixed(1) },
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
            <span class="small-text">${new Date(report.uploadedAt).toLocaleString()} &bull; ${formatBytes(report.size)}</span>
          </div>
          <button class="btn-secondary view-report-btn" data-name="${report.storedName}">View</button>
        </li>
      `
    )
    .join("");

  // Attach view handlers
  reportNode.querySelectorAll(".view-report-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await invoke("open_report", { storedName: btn.dataset.name });
      } catch (error) {
        showToast(error, "error");
      }
    });
  });
}

// ── Integrations ─────────────────────────────────────────────────────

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
        await invoke("google_fit_sync");
        await loadDashboard();
        showToast("Google Fit synced");
      } catch (error) {
        showToast(error, "error");
      }
    });

    document.getElementById("googleFitDisconnect").addEventListener("click", async () => {
      try {
        await invoke("google_fit_disconnect");
        await loadDashboard();
        showToast("Google Fit disconnected");
      } catch (error) {
        showToast(error, "error");
      }
    });
  } else {
    statusNode.textContent = "Not connected";
    actionsNode.innerHTML = `<button id="googleFitConnect" class="btn-primary">Connect Google Fit</button>`;

    document.getElementById("googleFitConnect").addEventListener("click", async () => {
      const btn = document.getElementById("googleFitConnect");
      btn.disabled = true;
      btn.textContent = "Waiting for browser...";
      try {
        await invoke("google_fit_auth");
        await loadDashboard();
        showToast("Google Fit connected successfully");
      } catch (error) {
        showToast(error, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Connect Google Fit";
      }
    });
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
    ["Apple Health", integrations.appleHealth],
  ].map(([label, value]) => {
    const status = value?.connected ? "Connected" : "Not connected";
    const lastSync = value?.lastSync ? new Date(value.lastSync).toLocaleString() : "-";
    return `${label}: ${status} (Last sync: ${lastSync})`;
  });

  integrationStatusNode.textContent = lines.join(" | ");
}

// ── Dashboard ────────────────────────────────────────────────────────

async function loadDashboard() {
  const data = await invoke("get_dashboard");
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
    showToast(error, "error");
  }
});

// ── Upload ───────────────────────────────────────────────────────────

document.getElementById("uploadBtn").addEventListener("click", async () => {
  try {
    const filePath = await openDialog({
      filters: [
        {
          name: "Reports",
          extensions: ["pdf", "png", "jpg", "jpeg", "webp", "heic", "heif"],
        },
      ],
    });

    if (!filePath) return; // User cancelled

    const notes = document.getElementById("uploadNotes").value;
    await invoke("upload_report", { path: filePath, notes });
    document.getElementById("uploadNotes").value = "";
    await loadDashboard();
    showToast("Report uploaded successfully");
  } catch (error) {
    showToast(error, "error");
  }
});

// ── Settings ─────────────────────────────────────────────────────────

async function loadSettings() {
  try {
    const config = await invoke("get_config");
    document.getElementById("settGoogleClientId").value = config.googleClientId || "";
    document.getElementById("settGoogleClientSecret").value = config.googleClientSecret || "";
    document.getElementById("settAppleHealthKey").value = config.appleHealthIngestKey || "";
    document.getElementById("settIngestPort").value = config.ingestPort || 3000;
  } catch (error) {
    console.error("Failed to load settings:", error);
  }
}

document.getElementById("saveSettingsBtn").addEventListener("click", async () => {
  const config = {
    googleClientId: document.getElementById("settGoogleClientId").value.trim(),
    googleClientSecret: document.getElementById("settGoogleClientSecret").value.trim(),
    appleHealthIngestKey: document.getElementById("settAppleHealthKey").value.trim(),
    ingestPort: parseInt(document.getElementById("settIngestPort").value, 10) || 3000,
  };

  try {
    await invoke("save_config_cmd", { config });
    document.getElementById("settingsStatus").textContent = "Settings saved.";
    showToast("Settings saved");
    setTimeout(() => {
      document.getElementById("settingsStatus").textContent = "";
    }, 3000);
  } catch (error) {
    showToast(error, "error");
  }
});

// ── Init ─────────────────────────────────────────────────────────────

loadDashboard().catch((error) => {
  showToast(error, "error");
});

loadSettings();
