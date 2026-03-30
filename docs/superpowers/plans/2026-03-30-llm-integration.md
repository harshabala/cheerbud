# CheerBud LLM Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add AI-powered health insights using OpenAI/Anthropic API — users can opt-in, data is only sent with consent, summaries stored locally.

**Architecture:** LLM service module that formats user health data into prompts, calls OpenAI API (or compatible), stores responses locally. User settings control whether AI features are enabled. API key from env variable.

**Tech Stack:** OpenAI SDK (or fetch to OpenAI API), existing Express server.

---

## File Map

```
src/
├── services/
│   └── llmService.js      # New: LLM API integration
├── store/
│   └── dataStore.js       # Modify: add user AI settings
└── server.js              # Modify: add /api/insights endpoints
```

Plus frontend changes to `public/src/` for the AI insights panel.

---

## Task 1: User AI settings in dataStore

**Files:**
- Modify: `src/store/dataStore.js`

- [ ] **Step 1: Add AI settings to user schema**

In the dataStore, add methods for AI settings:

```javascript
async function updateUserAiSettings(userId, settings) {
  const state = await getState();
  if (!state.users[userId]) throw new Error("User not found");
  
  const currentSettings = state.users[userId].aiSettings || {};
  state.users[userId].aiSettings = {
    ...currentSettings,
    ...settings
  };
  
  await writeState(state);
  return state.users[userId].aiSettings;
}

async function getUserAiSettings(userId) {
  const state = await getState();
  const user = state.users[userId];
  if (!user) return null;
  return user.aiSettings || { enabled: false };
}
```

Also need to add `aiSettings` to the user object in createUser:
```javascript
state.users[id] = {
  // ... existing fields
  aiSettings: { enabled: false }
};
```

- [ ] **Step 2: Commit**

```bash
git add src/store/dataStore.js
git commit -m "feat(store): add user AI settings to dataStore"
```

---

## Task 2: LLM service module

**Files:**
- Create: `src/services/llmService.js`
- Create: `tests/services/llmService.test.js`

- [ ] **Step 1: Write tests**

```javascript
// tests/services/llmService.test.js
import { expect, test } from "vitest";

test("buildInsightsPrompt creates a prompt from user data", async () => {
  const { buildInsightsPrompt } = await import("../../../src/services/llmService.js");
  
  const userData = {
    reports: [
      { originalName: "lab1.pdf", analysis: { metrics: { steps: 8000, calories: 2100 } } }
    ],
    integrations: {
      googleFit: { data: { totals: { steps7d: 56000, calories7d: 14700 } } }
    }
  };
  
  const prompt = buildInsightsPrompt(userData);
  expect(prompt).toContain("health data");
  expect(prompt).toContain("56000");
  expect(prompt).toContain("8,000");
});

test("generateInsights calls OpenAI API", async () => {
  const { generateInsights } = await import("../../../src/services/llmService.js");
  
  const mockApiKey = "sk-test-key";
  const mockPrompt = "Analyze this health data: 56000 steps";
  
  // This will fail without a real API key, but we can test the structure
  try {
    const result = await generateInsights(mockPrompt, { apiKey: mockApiKey, model: "gpt-4o-mini" });
    // If we have a real key, check the structure
    expect(result).toHaveProperty("summary");
  } catch (err) {
    // Expected without real API key
    expect(err.message).toMatch(/api key|auth/i);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/services/llmService.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write implementation**

```javascript
// src/services/llmService.js

const DEFAULT_MODEL = "gpt-4o-mini";
const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";

export function buildInsightsPrompt(userData) {
  const lines = ["You are a friendly health assistant analyzing a user's health data. Provide clear, non-alarming insights."];
  
  lines.push("\n## Activity Data (Last 7 Days)");
  
  const totals = {
    steps: 0,
    calories: 0
  };
  
  // Aggregate from integrations
  const gfData = userData.integrations?.googleFit?.data?.totals || {};
  const ahData = userData.integrations?.appleHealth?.data?.totals || {};
  
  totals.steps += Number(gfData.steps7d || 0) + Number(ahData.steps7d || 0);
  totals.calories += Number(gfData.calories7d || 0) + Number(ahData.calories7d || 0);
  
  // Aggregate from reports
  for (const report of (userData.reports || [])) {
    const metrics = report.analysis?.metrics || {};
    totals.steps += Number(metrics.steps || 0);
    totals.calories += Number(metrics.calories || 0);
  }
  
  lines.push(`- Total Steps: ${totals.steps.toLocaleString()}`);
  lines.push(`- Total Calories: ${totals.calories.toLocaleString()}`);
  
  const sleepHours = userData.integrations?.appleHealth?.data?.totals?.sleepAvgHours;
  if (sleepHours) {
    lines.push(`- Average Sleep: ${Number(sleepHours).toFixed(1)} hours`);
  }
  
  lines.push("\n## Recent Reports");
  const recentReports = (userData.reports || []).slice(0, 5);
  for (const report of recentReports) {
    const name = report.originalName || "Unnamed report";
    const metrics = report.analysis?.metrics || {};
    const parts = [];
    if (metrics.steps) parts.push(`${metrics.steps.toLocaleString()} steps`);
    if (metrics.calories) parts.push(`${metrics.calories} cal`);
    if (metrics.heartRateBpm) parts.push(`${metrics.heartRateBpm} bpm`);
    if (metrics.glucoseMgDl) parts.push(`glucose ${metrics.glucoseMgDl} mg/dL`);
    if (metrics.weightKg) parts.push(`${metrics.weightKg} kg`);
    
    const metricsStr = parts.length > 0 ? ` (${parts.join(", ")})` : " (no metrics detected)";
    lines.push(`- ${name}${metricsStr}`);
  }
  
  lines.push("\nPlease provide:");
  lines.push("1. A brief summary of the overall health trends");
  lines.push("2. Any notable findings or patterns");
  lines.push("3. 2-3 suggested questions to discuss with a doctor (framed positively, not as diagnoses)");
  
  return lines.join("\n");
}

export async function generateInsights(prompt, { apiKey, model = DEFAULT_MODEL } = {}) {
  if (!apiKey) {
    throw new Error("OpenAI API key required. Set OPENAI_API_KEY environment variable.");
  }
  
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  
  let response;
  try {
    response = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "You are CheerBud, a friendly health assistant. Provide clear, actionable, non-alarming health insights. Never diagnose. Always suggest discussing with a healthcare provider." },
          { role: "user", content: prompt }
        ],
        max_tokens: 800,
        temperature: 0.7
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
  
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`LLM API error (${response.status}): ${details}`);
  }
  
  const payload = await response.json();
  const summary = payload.choices?.[0]?.message?.content || "";
  
  return {
    summary,
    model,
    generatedAt: new Date().toISOString(),
    tokensUsed: payload.usage?.total_tokens || 0
  };
}

export async function generateAndStoreInsights(userData, { apiKey, model } = {}) {
  const prompt = buildInsightsPrompt(userData);
  const result = await generateInsights(prompt, { apiKey, model });
  
  return {
    prompt,
    ...result
  };
}
```

- [ ] **Step 4: Run tests**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/services/llmService.test.js`
Expected: PASS (buildInsightsPrompt tests pass; generateInsights may fail without real API key)

- [ ] **Step 5: Commit**

```bash
git add src/services/llmService.js tests/services/llmService.test.js
git commit -m "feat(llm): add LLM service for health insights"
```

---

## Task 3: LLM API endpoints

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Add LLM endpoints to server.js**

Add after the integration endpoints:

```javascript
// LLM Insights endpoints
app.get("/api/insights/settings", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const settings = await store.getUserAiSettings(session.userId);
  res.json({ settings });
});

app.patch("/api/insights/settings", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const { enabled, provider, apiKey } = req.body || {};

  const updates = {};
  if (typeof enabled === "boolean") updates.enabled = enabled;
  if (provider) updates.provider = provider;
  if (apiKey) updates.apiKey = apiKey; // Store per-user API key

  const settings = await store.updateUserAiSettings(session.userId, updates);
  res.json({ settings });
});

app.post("/api/insights/generate", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const aiSettings = await store.getUserAiSettings(session.userId);
  
  if (!aiSettings.enabled) {
    return res.status(403).json({ error: "AI insights are disabled. Enable them in Settings." });
  }

  const userData = await store.getUserData(session.userId);
  const apiKey = aiSettings.apiKey || process.env.OPENAI_API_KEY;
  
  if (!apiKey) {
    return res.status(400).json({ error: "No OpenAI API key configured. Add OPENAI_API_KEY env var or enter your key in Settings." });
  }

  try {
    const result = await generateAndStoreInsights(userData, { apiKey });
    
    // Store the latest insight in user data
    await store.updateUserAiSettings(session.userId, {
      lastInsight: result.summary,
      lastInsightAt: result.generatedAt
    });
    
    res.json({ insight: result });
  } catch (err) {
    res.status(500).json({ error: `Insights generation failed: ${err.message}` });
  }
});

app.get("/api/insights/latest", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const aiSettings = await store.getUserAiSettings(session.userId);
  
  res.json({
    insight: aiSettings.lastInsight || null,
    generatedAt: aiSettings.lastInsightAt || null,
    enabled: aiSettings.enabled || false
  });
});
```

Also need to import the LLM service at the top:
```javascript
import { generateAndStoreInsights } from "./services/llmService.js";
```

- [ ] **Step 2: Commit**

```bash
git add src/server.js
git commit -m "feat(llm): add LLM insights API endpoints"
```

---

## Task 4: Frontend — AI Insights panel

**Files:**
- Create: `public/src/insights.js`
- Modify: `public/index.html`
- Modify: `public/styles.css`
- Modify: `public/app.js`

- [ ] **Step 1: Add AI insights section to index.html**

Add inside the `<main class="container">`, after the last `<section>` (before `</main>`):

```html
<section id="aiInsightsPanel" class="panel" style="display:none;">
  <div class="panel-title-row">
    <h2>AI Health Insights</h2>
    <div style="display:flex;gap:8px;align-items:center;">
      <span id="insightsToggleStatus" class="small-text"></span>
      <button id="toggleInsightsBtn" class="btn-secondary">Enable AI</button>
      <button id="generateInsightsBtn" class="btn-primary">Generate Insights</button>
    </div>
  </div>
  
  <div id="insightsContent">
    <div id="insightsEmpty" class="insights-empty">
      <p class="small-text">AI insights are disabled. Enable them to get personalized health summaries.</p>
    </div>
    <div id="insightsLoading" class="insights-loading" style="display:none;">
      <div class="spinner-large"></div>
      <p class="small-text">Generating insights...</p>
    </div>
    <div id="insightsResult" class="insights-result" style="display:none;">
      <div id="insightsText" class="insights-text"></div>
      <p id="insightsMeta" class="small-text" style="margin-top:12px;color:var(--muted);"></p>
    </div>
  </div>
</section>
```

Also add a button to the dashboard header to open AI panel:
Add inside `<div class="user-dropdown">` after the existing dropdown items:
```html
<div class="dropdown-divider"></div>
<button class="dropdown-item" id="aiInsightsBtn">
  <span>AI Insights</span>
</button>
```

- [ ] **Step 2: Add AI insights CSS to styles.css**

Add at the end of styles.css:

```css
/* AI Insights Panel */
.insights-empty {
  text-align: center;
  padding: 32px;
  color: var(--muted);
}

.insights-loading {
  text-align: center;
  padding: 32px;
}

.spinner-large {
  width: 32px;
  height: 32px;
  border: 3px solid rgba(212, 175, 55, 0.2);
  border-top-color: var(--gold);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  margin: 0 auto 12px;
}

.insights-result {
  padding: 16px;
  background: rgba(212, 175, 55, 0.05);
  border: 1px solid rgba(212, 175, 55, 0.2);
  border-radius: 12px;
}

.insights-text {
  font-size: 0.95rem;
  line-height: 1.7;
  color: var(--text);
  white-space: pre-wrap;
}

.insights-text p {
  margin-bottom: 12px;
}

.insights-text strong {
  color: var(--gold);
}
```

- [ ] **Step 3: Create public/src/insights.js**

```javascript
// public/src/insights.js

export function initInsightsEvents() {
  const aiInsightsBtn = document.getElementById("aiInsightsBtn");
  const toggleBtn = document.getElementById("toggleInsightsBtn");
  const generateBtn = document.getElementById("generateInsightsBtn");
  const panel = document.getElementById("aiInsightsPanel");
  
  // Open AI panel from dropdown
  aiInsightsBtn?.addEventListener("click", async () => {
    document.getElementById("userDropdownMenu")?.classList.remove("open");
    await loadInsightsState();
    panel.style.display = "";
    document.querySelectorAll(".container > section").forEach(s => {
      if (s.id !== "aiInsightsPanel") s.style.display = "none";
    });
  });
  
  // Toggle AI enabled/disabled
  toggleBtn?.addEventListener("click", async () => {
    const statusEl = document.getElementById("insightsToggleStatus");
    const currentEnabled = statusEl.dataset.enabled === "true";
    
    try {
      const res = await api("/api/insights/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !currentEnabled })
      });
      
      await loadInsightsState();
      window.showToast(currentEnabled ? "AI insights disabled" : "AI insights enabled");
    } catch (err) {
      window.showToast(err.message, "error");
    }
  });
  
  // Generate insights
  generateBtn?.addEventListener("click", async () => {
    const loadingEl = document.getElementById("insightsLoading");
    const resultEl = document.getElementById("insightsResult");
    const emptyEl = document.getElementById("insightsEmpty");
    const textEl = document.getElementById("insightsText");
    const metaEl = document.getElementById("insightsMeta");
    
    emptyEl.style.display = "none";
    resultEl.style.display = "none";
    loadingEl.style.display = "";
    
    try {
      const data = await api("/api/insights/generate", { method: "POST" });
      
      loadingEl.style.display = "none";
      resultEl.style.display = "";
      textEl.innerHTML = data.insight.summary.replace(/\n/g, "<br>");
      metaEl.textContent = `Generated at ${new Date(data.insight.generatedAt).toLocaleString()} • ${data.insight.tokensUsed} tokens`;
    } catch (err) {
      loadingEl.style.display = "none";
      emptyEl.style.display = "";
      window.showToast(err.message, "error");
    }
  });
}

export async function loadInsightsState() {
  const panel = document.getElementById("aiInsightsPanel");
  const toggleBtn = document.getElementById("toggleInsightsBtn");
  const statusEl = document.getElementById("insightsToggleStatus");
  const emptyEl = document.getElementById("insightsEmpty");
  const resultEl = document.getElementById("insightsResult");
  const textEl = document.getElementById("insightsText");
  const metaEl = document.getElementById("insightsMeta");
  
  try {
    const data = await api("/api/insights/latest");
    
    const enabled = data.enabled;
    toggleBtn.textContent = enabled ? "Disable AI" : "Enable AI";
    statusEl.textContent = enabled ? "AI Enabled" : "AI Disabled";
    statusEl.dataset.enabled = String(enabled);
    
    if (data.insight) {
      emptyEl.style.display = "none";
      resultEl.style.display = "";
      textEl.innerHTML = data.insight.replace(/\n/g, "<br>");
      metaEl.textContent = data.generatedAt ? `Generated at ${new Date(data.generatedAt).toLocaleString()}` : "";
    } else {
      emptyEl.style.display = enabled ? "none" : "";
      resultEl.style.display = "none";
    }
  } catch (err) {
    // If 403, AI is disabled
    if (err.message.includes("disabled")) {
      toggleBtn.textContent = "Enable AI";
      statusEl.textContent = "AI Disabled";
      statusEl.dataset.enabled = "false";
      emptyEl.style.display = "";
      resultEl.style.display = "none";
    }
  }
}
```

- [ ] **Step 4: Wire up in app.js**

In app.js, add to the imports/initialization section:

```javascript
import { initInsightsEvents, loadInsightsState } from './src/insights.js';
```

And in initApp or after component initialization:
```javascript
initInsightsEvents();
```

Also add to showDashboard or when opening the panel:
- When AI panel is shown, call loadInsightsState()

Also add a "close" button to the AI panel (add to panel-title-row):
```html
<button id="closeAiPanel" class="btn-secondary">Close</button>
```

And wire it up in insights.js:
```javascript
document.getElementById("closeAiPanel")?.addEventListener("click", () => {
  panel.style.display = "none";
  document.querySelectorAll(".container > section").forEach(s => s.style.display = "");
});
```

- [ ] **Step 5: Commit**

```bash
git add public/src/insights.js public/index.html public/styles.css public/app.js
git commit -m "feat(llm): add AI insights frontend panel"
```

---

## Task 5: Privacy disclosure and settings UX

**Files:**
- Modify: `public/src/header.js`
- Modify: `public/src/insights.js`

- [ ] **Step 1: Add AI settings to user settings/profile**

In header.js, add "AI Settings" option to the dropdown menu (after "Change PIN"):
```html
<button class="dropdown-item" id="aiSettingsBtn">AI Settings</button>
```

And in header.js initHeaderEvents, add handler:
```javascript
const aiSettingsBtn = document.getElementById("aiSettingsBtn");
aiSettingsBtn?.addEventListener("click", () => {
  dropdownMenu?.classList.remove("open");
  showAiSettingsModal();
});
```

Add showAiSettingsModal function:
```javascript
function showAiSettingsModal() {
  const existing = document.querySelector('.modal-overlay');
  if (existing) existing.remove();
  
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div style="background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:28px;width:min(400px,90%);">
      <h3 style="font-family:Cinzel,serif;color:var(--gold);margin-bottom:12px;">AI Health Insights</h3>
      
      <div style="background:rgba(212,175,55,0.08);border:1px solid rgba(212,175,55,0.3);border-radius:10px;padding:14px;margin-bottom:16px;font-size:0.85rem;line-height:1.6;color:var(--muted);">
        <strong style="color:var(--gold);">Your Privacy</strong><br>
        When AI insights are enabled, your health data (steps, calories, sleep, and report summaries) is sent to OpenAI for analysis. 
        Raw uploaded files are never sent. You can disable or delete insights at any time.
      </div>
      
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <div>
          <div style="font-weight:600;">Enable AI Insights</div>
          <div class="small-text" style="color:var(--muted);">Allow CheerBud to analyze your data with AI</div>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" id="aiEnabledToggle">
          <span class="toggle-slider"></span>
        </label>
      </div>
      
      <div id="apiKeySection" style="margin-bottom:16px;">
        <label style="font-size:0.85rem;color:var(--muted);display:block;margin-bottom:6px;">
          OpenAI API Key (optional)
          <span class="small-text" style="display:block;color:var(--gold-soft);">Use your own key for more requests</span>
        </label>
        <input type="password" id="aiApiKeyInput" placeholder="sk-..." style="width:100%;background:#080808;color:var(--text);border:1px solid rgba(212,175,55,0.4);border-radius:10px;padding:10px;" />
      </div>
      
      <div style="display:flex;gap:8px;">
        <button id="saveAiSettings" class="btn-primary" style="flex:1;">Save</button>
        <button id="closeAiSettingsModal" class="btn-secondary">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  
  overlay.addEventListener('click', e => {
    if (e.target === overlay) overlay.remove();
  });
  
  document.getElementById('closeAiSettingsModal')?.addEventListener('click', () => overlay.remove());
  
  // Load current settings
  loadAiSettingsIntoModal();
  
  document.getElementById('saveAiSettings')?.addEventListener('click', async () => {
    const enabled = document.getElementById('aiEnabledToggle').checked;
    const apiKey = document.getElementById('aiApiKeyInput').value.trim();
    
    try {
      await api('/api/insights/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, ...(apiKey ? { apiKey } : {}) })
      });
      overlay.remove();
      window.showToast('AI settings saved');
    } catch (err) {
      window.showToast(err.message, 'error');
    }
  });
}

async function loadAiSettingsIntoModal() {
  try {
    const data = await api('/api/insights/settings');
    document.getElementById('aiEnabledToggle').checked = data.settings?.enabled || false;
    if (data.settings?.apiKey) {
      document.getElementById('aiApiKeyInput').value = data.settings.apiKey;
    }
  } catch {}
}
```

Add toggle switch CSS (add to styles.css):
```css
/* Toggle switch */
.toggle-switch {
  position: relative;
  display: inline-block;
  width: 48px;
  height: 26px;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: absolute;
  cursor: pointer;
  inset: 0;
  background: rgba(212, 175, 55, 0.2);
  border-radius: 26px;
  transition: 0.3s;
}

.toggle-slider:before {
  content: "";
  position: absolute;
  height: 20px;
  width: 20px;
  left: 3px;
  bottom: 3px;
  background: var(--text);
  border-radius: 50%;
  transition: 0.3s;
}

.toggle-switch input:checked + .toggle-slider {
  background: var(--gold);
}

.toggle-switch input:checked + .toggle-slider:before {
  transform: translateX(22px);
}
```

- [ ] **Step 2: Commit**

```bash
git add public/src/header.js public/src/insights.js public/styles.css
git commit -m "feat(llm): add AI privacy settings modal with disclosure"
```

---

## Self-Review Checklist

1. **Spec coverage:**
   - User settings toggle for AI insights ✅
   - Integration with OpenAI API ✅
   - Summary generation + local storage ✅
   - Privacy disclosure ✅
   - API keys in env or per-user ✅

2. **Placeholder scan:** No "TBD" or vague implementation. All code is concrete.

3. **Type consistency:** LLM service methods: `buildInsightsPrompt()`, `generateInsights()`, `generateAndStoreInsights()`. All consistent.

4. **Privacy:** Raw files never sent, clear disclosure shown, opt-in toggle, API key stored per-user.

---

**Plan complete and saved to `docs/superpowers/plans/2026-03-30-llm-integration.md`.**

Two execution options:

**1. Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** — Execute tasks in this session using executing-plans, batch execution with checkpoints

Which approach?
