# CheerBud Integrations Completion — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete Google Fit browser OAuth and Apple Health iOS Shortcut ingest so both integrations work end-to-end.

**Architecture:** Server-side OAuth for Google Fit with persistent token storage in a JSON file; push-based ingest endpoint for Apple Health that receives data from an iOS Shortcut. No new npm dependencies — raw `fetch` for Google OAuth. Frontend updated to reflect connect/disconnect states instead of manual token/URL forms.

**Tech Stack:** Node.js, Express, vanilla JS, raw Google OAuth2 endpoints

**Spec:** `docs/superpowers/specs/2026-03-18-integrations-completion-design.md`

---

## File Structure

| File | Responsibility |
|------|---------------|
| `src/services/googleFitService.js` | Google OAuth URL building, token exchange, token refresh, token file I/O, fitness data fetching |
| `src/services/appleHealthService.js` | Validate and normalize Apple Health ingest payloads |
| `src/server.js` | All Express routes, middleware, server startup |
| `public/index.html` | Dashboard markup — integration sections updated |
| `public/app.js` | Frontend logic — rendering, event handlers, toast notifications |
| `.env.example` | Environment variable template |
| `.gitignore` | Ignore token file |
| `README.md` | Setup instructions for OAuth and iOS Shortcut |

---

### Task 1: Google Fit Token I/O Functions

**Files:**
- Modify: `src/services/googleFitService.js`

- [ ] **Step 1: Add token file I/O functions**

Add `loadTokens()`, `saveTokens()`, `deleteTokens()` to `googleFitService.js`. These read/write `data/google-fit-tokens.json`. Place them above the existing `fetchGoogleFitSummary` function.

```js
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOKEN_PATH = path.resolve(__dirname, "../../data/google-fit-tokens.json");
const DATA_DIR = path.resolve(__dirname, "../../data");

export async function loadTokens() {
  try {
    const raw = await fs.readFile(TOKEN_PATH, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function saveTokens(tokens) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(TOKEN_PATH, JSON.stringify(tokens, null, 2), "utf8");
}

export async function deleteTokens() {
  try {
    await fs.unlink(TOKEN_PATH);
  } catch {
    // file may not exist, that's fine
  }
}
```

- [ ] **Step 2: Verify the server still starts**

Run: `cd /Users/harshabalakrishnan/code/CheerBud && node -e "import('./src/services/googleFitService.js').then(() => console.log('OK'))"`
Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add src/services/googleFitService.js
git commit -m "feat: add Google Fit token file I/O functions"
```

---

### Task 2: Google Fit OAuth Functions (buildAuthUrl, exchangeAuthCode, refreshAccessToken)

**Files:**
- Modify: `src/services/googleFitService.js`

- [ ] **Step 1: Add OAuth helper functions**

Add these below the token I/O functions in `googleFitService.js`:

```js
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_FIT_SCOPE = "https://www.googleapis.com/auth/fitness.activity.read";

export function buildAuthUrl({ clientId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_FIT_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeAuthCode({ code, clientId, clientSecret, redirectUri }) {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code"
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token exchange failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000
  };
}

export async function refreshAccessToken({ refreshToken, clientId, clientSecret }) {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token"
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token refresh failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  return {
    accessToken: data.access_token,
    refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000
  };
}
```

- [ ] **Step 2: Add a helper to get a valid access token (load + refresh if needed)**

Add this below the OAuth functions:

```js
export async function getValidAccessToken({ clientId, clientSecret }) {
  const tokens = await loadTokens();
  if (!tokens) return null;

  if (Date.now() < tokens.expiresAt - 60_000) {
    return tokens.accessToken;
  }

  try {
    const refreshed = await refreshAccessToken({
      refreshToken: tokens.refreshToken,
      clientId,
      clientSecret
    });
    await saveTokens(refreshed);
    return refreshed.accessToken;
  } catch {
    await deleteTokens();
    return null;
  }
}
```

- [ ] **Step 3: Verify module loads**

Run: `cd /Users/harshabalakrishnan/code/CheerBud && node -e "import('./src/services/googleFitService.js').then(() => console.log('OK'))"`
Expected: `OK`

- [ ] **Step 4: Commit**

```bash
git add src/services/googleFitService.js
git commit -m "feat: add Google Fit OAuth URL builder, token exchange, and refresh"
```

---

### Task 3: Google Fit Server Routes (auth, callback, disconnect, modify sync)

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Add in-memory state store for OAuth CSRF and import new functions**

At the top of `server.js`, update the import from `googleFitService.js` and add a state variable:

```js
import {
  fetchGoogleFitSummary,
  buildAuthUrl,
  exchangeAuthCode,
  getValidAccessToken,
  loadTokens,
  saveTokens,
  deleteTokens
} from "./services/googleFitService.js";
```

Below the `app` declaration, add:

```js
let pendingOAuthState = null;
```

- [ ] **Step 2: Add GET /api/integrations/google-fit/auth route**

Add this before the existing Google Fit sync route:

```js
app.get("/api/integrations/google-fit/auth", (_req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/api/integrations/google-fit/callback";

  if (!clientId) {
    res.status(500).json({ error: "GOOGLE_CLIENT_ID not configured." });
    return;
  }

  pendingOAuthState = crypto.randomUUID();
  const url = buildAuthUrl({ clientId, redirectUri, state: pendingOAuthState });
  res.redirect(url);
});
```

- [ ] **Step 3: Add GET /api/integrations/google-fit/callback route**

```js
app.get("/api/integrations/google-fit/callback", async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    res.redirect(`/?googleFitError=${encodeURIComponent(error)}`);
    return;
  }

  if (!state || state !== pendingOAuthState) {
    res.redirect("/?googleFitError=invalid_state");
    return;
  }
  pendingOAuthState = null;

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/api/integrations/google-fit/callback";

  try {
    const tokens = await exchangeAuthCode({ code, clientId, clientSecret, redirectUri });
    await saveTokens(tokens);

    let data = {};
    try {
      data = await fetchGoogleFitSummary({ accessToken: tokens.accessToken });
    } catch {
      // Initial fetch failed — connection is still valid, data will be empty
    }

    await updateIntegration("googleFit", {
      connected: true,
      lastSync: new Date().toISOString(),
      data
    });

    res.redirect("/?googleFitConnected=1");
  } catch {
    res.redirect("/?googleFitError=token_exchange_failed");
  }
});
```

- [ ] **Step 4: Replace the existing Google Fit sync route**

Replace the current `app.post("/api/integrations/google-fit/sync", ...)` with:

```js
app.post("/api/integrations/google-fit/sync", async (_req, res) => {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    const accessToken = await getValidAccessToken({ clientId, clientSecret });
    if (!accessToken) {
      res.status(400).json({ error: "Google Fit not connected. Please connect first." });
      return;
    }

    const data = await fetchGoogleFitSummary({ accessToken });

    const integrationState = await updateIntegration("googleFit", {
      connected: true,
      lastSync: new Date().toISOString(),
      data
    });

    res.json({ integration: integrationState });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});
```

- [ ] **Step 5: Add POST /api/integrations/google-fit/disconnect route**

```js
app.post("/api/integrations/google-fit/disconnect", async (_req, res) => {
  await deleteTokens();
  await updateIntegration("googleFit", {
    connected: false,
    lastSync: null,
    data: {}
  });
  res.json({ ok: true });
});
```

- [ ] **Step 6: Verify the server starts**

Run: `cd /Users/harshabalakrishnan/code/CheerBud && timeout 3 node src/server.js || true`
Expected: `Health app running on http://localhost:3000` (or next available port)

- [ ] **Step 7: Commit**

```bash
git add src/server.js
git commit -m "feat: add Google Fit OAuth auth, callback, disconnect routes; update sync to use stored tokens"
```

---

### Task 4: Apple Health Validate & Normalize Function

**Files:**
- Modify: `src/services/appleHealthService.js`

- [ ] **Step 1: Replace file contents with validateAndNormalizeIngest**

Replace the entire file content:

```js
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateAndNormalizeIngest(body) {
  const errors = [];

  if (typeof body.steps7d !== "number" || body.steps7d < 0) {
    errors.push("steps7d must be a number >= 0");
  }
  if (typeof body.calories7d !== "number" || body.calories7d < 0) {
    errors.push("calories7d must be a number >= 0");
  }
  if (typeof body.sleepAvgHours !== "number" || body.sleepAvgHours < 0) {
    errors.push("sleepAvgHours must be a number >= 0");
  }
  if (!Array.isArray(body.trend)) {
    errors.push("trend must be an array");
  } else {
    for (let i = 0; i < body.trend.length; i++) {
      const item = body.trend[i];
      if (typeof item.date !== "string" || !DATE_RE.test(item.date)) {
        errors.push(`trend[${i}].date must be a YYYY-MM-DD string`);
      }
      if (typeof item.steps !== "number" || item.steps < 0) {
        errors.push(`trend[${i}].steps must be a number >= 0`);
      }
      if (typeof item.calories !== "number" || item.calories < 0) {
        errors.push(`trend[${i}].calories must be a number >= 0`);
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      provider: "appleHealth",
      syncedAt: new Date().toISOString(),
      totals: {
        steps7d: body.steps7d,
        calories7d: body.calories7d,
        sleepAvgHours: body.sleepAvgHours
      },
      trend: body.trend
    }
  };
}
```

- [ ] **Step 2: Verify module loads**

Run: `cd /Users/harshabalakrishnan/code/CheerBud && node -e "import('./src/services/appleHealthService.js').then(() => console.log('OK'))"`
Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add src/services/appleHealthService.js
git commit -m "feat: replace Apple Health bridge client with ingest validation and normalization"
```

---

### Task 5: Apple Health Ingest Server Route

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Update the Apple Health import**

Change the import from:
```js
import { fetchAppleHealthSummary } from "./services/appleHealthService.js";
```
to:
```js
import { validateAndNormalizeIngest } from "./services/appleHealthService.js";
```

- [ ] **Step 2: Replace the Apple Health sync route with the ingest route**

Remove the existing `app.post("/api/integrations/apple-health/sync", ...)` route and add:

```js
app.post("/api/integrations/apple-health/ingest", (req, res) => {
  const expectedKey = process.env.APPLE_HEALTH_INGEST_KEY;
  if (expectedKey && req.headers["x-api-key"] !== expectedKey) {
    res.status(401).json({ error: "Invalid API key" });
    return;
  }

  const result = validateAndNormalizeIngest(req.body);
  if (!result.valid) {
    res.status(400).json({ error: result.errors.join("; ") });
    return;
  }

  updateIntegration("appleHealth", {
    connected: true,
    lastSync: new Date().toISOString(),
    data: result.data
  }).then((integrationState) => {
    res.status(201).json({ integration: integrationState });
  });
});
```

- [ ] **Step 3: Verify server starts and health endpoint works**

Run: `cd /Users/harshabalakrishnan/code/CheerBud && timeout 3 node src/server.js || true`
Expected: `Health app running on http://localhost:3000` (or next available port)

- [ ] **Step 4: Commit**

```bash
git add src/server.js
git commit -m "feat: add Apple Health ingest endpoint; remove bridge sync endpoint"
```

---

### Task 6: Update Frontend HTML

**Files:**
- Modify: `public/index.html`

- [ ] **Step 1: Replace the integrations panel content**

Replace the entire `<section class="panel two-col">` section (the integrations + upload section) with:

```html
<section class="panel two-col">
  <div>
    <h2>Integrations</h2>

    <div class="form-stack">
      <h3>Google Fit</h3>
      <div id="googleFitStatus" class="small-text">Checking...</div>
      <div id="googleFitActions"></div>
    </div>

    <div class="form-stack">
      <h3>Apple Health</h3>
      <div id="appleHealthStatus" class="small-text">Checking...</div>
      <div id="appleHealthActions">
        <details>
          <summary class="small-text" style="cursor:pointer;color:var(--gold)">Setup Guide (iOS Shortcut)</summary>
          <ol class="small-text" style="margin-top:8px;padding-left:18px;line-height:1.7">
            <li>Open <strong>Shortcuts</strong> app on iPhone</li>
            <li>Create new Shortcut</li>
            <li>Add <em>Find Health Samples</em> for Steps, Active Energy, Sleep (last 7 days)</li>
            <li>Use <em>Get Dictionary</em> to build JSON with keys: <code>steps7d</code>, <code>calories7d</code>, <code>sleepAvgHours</code>, <code>trend</code></li>
            <li>Add <em>Get Contents of URL</em> → POST to <code>http://&lt;mac-ip&gt;:3000/api/integrations/apple-health/ingest</code></li>
            <li>Set header <code>Content-Type: application/json</code></li>
            <li>Optional: add <code>x-api-key</code> header if you set <code>APPLE_HEALTH_INGEST_KEY</code></li>
            <li>Automate via <strong>Shortcuts Automations</strong> (e.g. daily at 8 AM)</li>
          </ol>
        </details>
      </div>
    </div>

    <div id="integrationStatus" class="small-text"></div>
  </div>

  <div>
    <h2>Upload Health Report</h2>
    <p class="small-text">Accepted formats: PDF, PNG, JPG, WEBP, HEIC</p>
    <form id="uploadForm" class="form-stack" enctype="multipart/form-data">
      <label>
        Report File
        <input type="file" name="report" accept=".pdf,image/*" required />
      </label>
      <label>
        Notes
        <textarea name="notes" rows="4" placeholder="Add report context"></textarea>
      </label>
      <button class="btn-primary" type="submit">Upload Report</button>
    </form>
  </div>
</section>
```

- [ ] **Step 2: Commit**

```bash
git add public/index.html
git commit -m "feat: update integrations HTML with connect/disconnect UI and Apple Health setup guide"
```

---

### Task 7: Update Frontend JavaScript

**Files:**
- Modify: `public/app.js`

- [ ] **Step 1: Remove old form handlers and add new integration rendering**

Replace the entire `public/app.js` file with the updated version. The key changes are:
- Remove `googleFitForm` and `appleHealthForm` submit handlers
- Add `renderGoogleFitSection()` and `renderAppleHealthSection()` functions
- Add query param toast detection for OAuth redirect
- Add disconnect and sync button handlers

```js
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

  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }

  return payload;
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
    await fetch("/api/reports/upload", {
      method: "POST",
      body: formData
    }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Upload failed");
      }
      return payload;
    });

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
```

- [ ] **Step 2: Commit**

```bash
git add public/app.js
git commit -m "feat: update frontend with Google Fit OAuth connect/disconnect and Apple Health status UI"
```

---

### Task 8: Update Config Files (.env.example, .gitignore)

**Files:**
- Modify: `.env.example`
- Modify: `.gitignore`

- [ ] **Step 1: Update .env.example**

Replace the entire `.env.example` content with:

```
PORT=3000
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3000/api/integrations/google-fit/callback
APPLE_HEALTH_INGEST_KEY=
```

- [ ] **Step 2: Add token file to .gitignore**

Append to `.gitignore`:

```
data/google-fit-tokens.json
```

- [ ] **Step 3: Commit**

```bash
git add .env.example .gitignore
git commit -m "chore: update env template and gitignore for OAuth and ingest"
```

---

### Task 9: Update README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Rewrite README with updated integration docs**

Replace the entire `README.md` with updated content that covers:
- Quick start (unchanged)
- API endpoints (updated list)
- Google Fit setup: create Google Cloud project, enable Fitness API, create OAuth credentials, set `.env` vars, connect via dashboard
- Apple Health setup: iOS Shortcut step-by-step instructions
- Storage notes

```markdown
# CheerBud Health App

A full-stack health dashboard with:
- Gold + black themed UI
- API-driven dashboard data
- Health report uploads (PDF + screenshots)
- Google Fit OAuth integration
- Apple Health sync via iOS Shortcut

## Quick start

1. Install dependencies:

\`\`\`bash
npm install
\`\`\`

2. Configure environment variables:

\`\`\`bash
cp .env.example .env
\`\`\`

3. Start app:

\`\`\`bash
npm run dev
\`\`\`

Open `http://localhost:3000`.

If port `3000` is busy, the server now automatically tries `3001`, `3002`, and so on.

If you want auto-restart on file changes, use:

\`\`\`bash
npm run dev:watch
\`\`\`

`dev:watch` watches only `src/` and `public/` to avoid restart loops from runtime data writes.

## API endpoints

- `GET /api/health` — health check
- `GET /api/dashboard` — dashboard summary + trend + reports + integration status
- `GET /api/reports` — list uploaded reports
- `POST /api/reports/upload` — upload health report (`multipart/form-data` with `report` field)
- `GET /api/integrations/google-fit/auth` — start Google Fit OAuth flow
- `GET /api/integrations/google-fit/callback` — OAuth callback (handled automatically)
- `POST /api/integrations/google-fit/sync` — sync Google Fit data (uses stored tokens)
- `POST /api/integrations/google-fit/disconnect` — disconnect Google Fit
- `POST /api/integrations/apple-health/ingest` — receive Apple Health data from iOS Shortcut

## Google Fit setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project (or use an existing one)
3. Enable the **Fitness API**
4. Go to **APIs & Services > Credentials**
5. Create an **OAuth 2.0 Client ID** (Web application type)
6. Add `http://localhost:3000/api/integrations/google-fit/callback` as an authorized redirect URI
7. Copy the Client ID and Client Secret into your `.env` file:

\`\`\`
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REDIRECT_URI=http://localhost:3000/api/integrations/google-fit/callback
\`\`\`

8. Start the app and click **Connect Google Fit** on the dashboard
9. Approve access in the Google consent screen
10. Data syncs automatically after connecting. Use **Sync Now** to refresh.

## Apple Health setup (iOS Shortcut)

Since Apple HealthKit is only available on iOS devices, data is pushed from your iPhone to CheerBud via an iOS Shortcut.

### Create the Shortcut

1. Open the **Shortcuts** app on your iPhone
2. Tap **+** to create a new Shortcut
3. Add **Find Health Samples** for:
   - **Steps** (last 7 days) — sum the results
   - **Active Energy** (last 7 days) — sum the results
   - **Sleep Analysis** (last 7 days) — calculate average hours
4. For daily trend data, add **Find Health Samples** for Steps and Active Energy grouped by day
5. Use **Get Dictionary** to build a JSON object:

\`\`\`json
{
  "steps7d": 52000,
  "calories7d": 3400,
  "sleepAvgHours": 7.2,
  "trend": [
    { "date": "2026-03-12", "steps": 8100, "calories": 510 }
  ]
}
\`\`\`

6. Add **Get Contents of URL**:
   - URL: `http://<your-mac-ip>:3000/api/integrations/apple-health/ingest`
   - Method: POST
   - Headers: `Content-Type: application/json`
   - Body: the dictionary from step 5

7. Optional: if you set `APPLE_HEALTH_INGEST_KEY` in `.env`, add an `x-api-key` header with the same value

### Automate it

Go to **Automations** in the Shortcuts app and set the Shortcut to run daily (e.g., 8 AM). Your health data will sync automatically.

### Find your Mac's IP

Run in Terminal: `ipconfig getifaddr en0`

Make sure your iPhone and Mac are on the same Wi-Fi network.

## Storage

- Uploaded files: `uploads/`
- App state JSON: `data/app-state.json`
- Google Fit tokens: `data/google-fit-tokens.json` (gitignored)
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: update README with Google Fit OAuth and Apple Health Shortcut instructions"
```

---

### Task 10: End-to-End Verification

**Files:** None (testing only)

- [ ] **Step 1: Start the server and test health endpoint**

Run: `cd /Users/harshabalakrishnan/code/CheerBud && node src/server.js &`
Then: `curl http://localhost:3000/api/health`
Expected: `{"status":"ok","timestamp":"..."}`

- [ ] **Step 2: Test dashboard endpoint**

Run: `curl http://localhost:3000/api/dashboard`
Expected: JSON with `summary`, `trend`, `integrations`, `reports` fields. Both integrations should show `connected: false`.

- [ ] **Step 3: Test Apple Health ingest with sample data**

Run:
```bash
curl -X POST http://localhost:3000/api/integrations/apple-health/ingest \
  -H "Content-Type: application/json" \
  -d '{"steps7d":52000,"calories7d":3400,"sleepAvgHours":7.2,"trend":[{"date":"2026-03-12","steps":8100,"calories":510}]}'
```
Expected: `201` response with `integration.connected: true`

- [ ] **Step 4: Verify dashboard reflects Apple Health data**

Run: `curl http://localhost:3000/api/dashboard`
Expected: `summary.steps7d` should be `52000`, Apple Health integration shows `connected: true`.

- [ ] **Step 5: Test Apple Health ingest validation (bad data)**

Run:
```bash
curl -X POST http://localhost:3000/api/integrations/apple-health/ingest \
  -H "Content-Type: application/json" \
  -d '{"steps7d":"bad","calories7d":3400,"sleepAvgHours":7.2,"trend":[]}'
```
Expected: `400` response with validation error about `steps7d`.

- [ ] **Step 6: Test Google Fit sync without connection**

Run: `curl -X POST http://localhost:3000/api/integrations/google-fit/sync`
Expected: `400` response with `"Google Fit not connected. Please connect first."`

- [ ] **Step 7: Test Google Fit auth redirect (requires GOOGLE_CLIENT_ID)**

Run: `curl -v http://localhost:3000/api/integrations/google-fit/auth`
Expected: If `GOOGLE_CLIENT_ID` not set → `500` with error. If set → `302` redirect to `accounts.google.com`.

- [ ] **Step 8: Verify frontend loads in browser**

Open `http://localhost:3000` in browser.
Expected: Dashboard renders, Google Fit shows "Not connected" with "Connect Google Fit" button, Apple Health shows "Not connected" with setup guide.

- [ ] **Step 9: Clean up test data and stop server**

Reset `data/app-state.json` to default state. Kill the background server process.

- [ ] **Step 10: Final commit**

```bash
git add data/app-state.json
git commit -m "test: verify end-to-end integration flows"
```
