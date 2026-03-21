# Vitest Critical Path Tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add ~19 Vitest unit tests covering CheerBud's riskiest code paths — token file management, OAuth exchange/refresh, health data validation, and state persistence.

**Architecture:** Three test files mirror the three source modules. File I/O tests use real temp directories via `fs.mkdtemp`, cleaned up after each test. Network calls (Google Fit API) are mocked with `vi.fn()`. A `CHEERBUD_DATA_DIR` env var makes file paths configurable for testing without changing production defaults.

**Tech Stack:** Vitest, Node.js `fs`/`os`/`path`, `vi.resetModules()` + dynamic `import()` for ESM module isolation.

**Spec:** `docs/superpowers/specs/2026-03-21-vitest-critical-tests-design.md`

---

## File Map

| Action | File | Responsibility |
|--------|------|---------------|
| Create | `vitest.config.js` | Vitest configuration |
| Create | `tests/services/appleHealthService.test.js` | 5 validation tests (pure logic) |
| Create | `tests/services/googleFitService.test.js` | 8 tests (file I/O + mocked fetch) |
| Create | `tests/store/dataStore.test.js` | 6 tests (file I/O) |
| Modify | `package.json` | Add vitest devDep, test scripts |
| Modify | `src/services/googleFitService.js:7-8` | Make `DATA_DIR`/`TOKEN_PATH` configurable |
| Modify | `src/store/dataStore.js:7` | Make `stateFilePath` configurable, add `mkdir` to `ensureStateFile` |

---

### Task 1: Install Vitest and Configure

**Files:**
- Modify: `package.json`
- Create: `vitest.config.js`

- [ ] **Step 1: Install vitest**

Run:
```bash
npm install --save-dev vitest
```

- [ ] **Step 2: Add test scripts to package.json**

Add to `"scripts"`:
```json
"test": "vitest run",
"test:watch": "vitest"
```

- [ ] **Step 3: Create vitest.config.js**

```js
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.js"],
  },
});
```

- [ ] **Step 4: Create test directory structure**

Run:
```bash
mkdir -p tests/services tests/store
```

- [ ] **Step 5: Verify vitest runs (no tests yet)**

Run:
```bash
npx vitest run
```
Expected: "No test files found" or similar — confirms vitest is wired up.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json vitest.config.js
git commit -m "chore: install vitest and add test configuration"
```

---

### Task 2: Testability Refactor — Configurable Data Paths

**Files:**
- Modify: `src/services/googleFitService.js:7-8`
- Modify: `src/store/dataStore.js:7,17-23`

- [ ] **Step 1: Refactor googleFitService.js paths**

Replace lines 7-8:
```js
const TOKEN_PATH = path.resolve(__dirname, "../../data/google-fit-tokens.json");
const DATA_DIR = path.resolve(__dirname, "../../data");
```

With:
```js
const DATA_DIR = process.env.CHEERBUD_DATA_DIR
  || path.resolve(__dirname, "../../data");
const TOKEN_PATH = path.join(DATA_DIR, "google-fit-tokens.json");
```

- [ ] **Step 2: Refactor dataStore.js paths and add mkdir to ensureStateFile**

Replace line 7:
```js
const stateFilePath = path.resolve(__dirname, "../../data/app-state.json");
```

With:
```js
const DATA_DIR = process.env.CHEERBUD_DATA_DIR
  || path.resolve(__dirname, "../../data");
const stateFilePath = path.join(DATA_DIR, "app-state.json");
```

Replace `ensureStateFile` (lines 17-23):
```js
async function ensureStateFile() {
  try {
    await fs.access(stateFilePath);
  } catch {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(stateFilePath, JSON.stringify(defaultState, null, 2), "utf8");
  }
}
```

- [ ] **Step 3: Verify app still starts**

Run:
```bash
node src/server.js &
sleep 2
curl -s http://localhost:3000/api/health
kill %1
```
Expected: `{"status":"ok"}` or similar health check response.

- [ ] **Step 4: Commit**

```bash
git add src/services/googleFitService.js src/store/dataStore.js
git commit -m "refactor: make data directory configurable via CHEERBUD_DATA_DIR env var"
```

---

### Task 3: Apple Health Validation Tests (Pure Logic)

**Files:**
- Create: `tests/services/appleHealthService.test.js`

No testability refactor needed — `appleHealthService.js` is pure logic with no file I/O or network calls.

- [ ] **Step 1: Write all 5 tests**

```js
import { describe, it, expect } from "vitest";
import { validateAndNormalizeIngest } from "../../src/services/appleHealthService.js";

describe("appleHealthService — validateAndNormalizeIngest", () => {
  const validPayload = {
    steps7d: 50000,
    calories7d: 14000,
    sleepAvgHours: 7.5,
    trend: [
      { date: "2026-03-15", steps: 7000, calories: 2000 },
      { date: "2026-03-16", steps: 8000, calories: 2100 },
    ],
  };

  it("rejects payload missing required fields", () => {
    const result = validateAndNormalizeIngest({});
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("steps7d"),
        expect.stringContaining("calories7d"),
        expect.stringContaining("sleepAvgHours"),
        expect.stringContaining("trend"),
      ])
    );
  });

  it("rejects payload with invalid types", () => {
    const result = validateAndNormalizeIngest({
      steps7d: "lots",
      calories7d: "many",
      sleepAvgHours: "enough",
      trend: "not-an-array",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(4);
  });

  it("rejects payload with negative top-level values", () => {
    const result = validateAndNormalizeIngest({
      steps7d: -100,
      calories7d: -200,
      sleepAvgHours: -1,
      trend: [],
    });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("steps7d"),
        expect.stringContaining("calories7d"),
        expect.stringContaining("sleepAvgHours"),
      ])
    );
  });

  it("accepts valid payload and returns normalized format", () => {
    const result = validateAndNormalizeIngest(validPayload);
    expect(result.valid).toBe(true);
    expect(result.data.provider).toBe("appleHealth");
    expect(result.data.syncedAt).toBeDefined();
    expect(result.data.totals).toEqual({
      steps7d: 50000,
      calories7d: 14000,
      sleepAvgHours: 7.5,
    });
    expect(result.data.trend).toEqual(validPayload.trend);
  });

  it("validates trend array items for date format and numeric fields", () => {
    const result = validateAndNormalizeIngest({
      steps7d: 1000,
      calories7d: 500,
      sleepAvgHours: 7,
      trend: [
        { date: "not-a-date", steps: -1, calories: "abc" },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("trend[0].date"),
        expect.stringContaining("trend[0].steps"),
        expect.stringContaining("trend[0].calories"),
      ])
    );
  });
});
```

- [ ] **Step 2: Run tests to verify they pass**

Run:
```bash
npx vitest run tests/services/appleHealthService.test.js
```
Expected: 5 tests PASS.

- [ ] **Step 3: Commit**

```bash
git add tests/services/appleHealthService.test.js
git commit -m "test: add Apple Health validation tests (5 tests)"
```

---

### Task 4: DataStore Persistence Tests (Real Temp Files)

**Files:**
- Create: `tests/store/dataStore.test.js`

- [ ] **Step 1: Write all 6 tests**

```js
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

describe("dataStore", () => {
  let tmpDir;
  let mod;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-store-"));
    process.env.CHEERBUD_DATA_DIR = tmpDir;
    vi.resetModules();
    mod = await import("../../src/store/dataStore.js");
  });

  afterEach(async () => {
    delete process.env.CHEERBUD_DATA_DIR;
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("getState returns default state when file does not exist", async () => {
    const state = await mod.getState();
    expect(state.reports).toEqual([]);
    expect(state.integrations.googleFit).toBeDefined();
    expect(state.integrations.appleHealth).toBeDefined();
  });

  it("saveState + getState round-trip works", async () => {
    const custom = {
      reports: [{ id: "r1", name: "blood-test.pdf" }],
      integrations: {
        googleFit: { connected: true, lastSync: "2026-03-20", data: {} },
        appleHealth: { connected: false, lastSync: null, data: {} },
      },
    };
    await mod.saveState(custom);
    const loaded = await mod.getState();
    expect(loaded).toEqual(custom);
  });

  it("addReport prepends report to state", async () => {
    const report1 = { id: "r1", name: "first.pdf" };
    const report2 = { id: "r2", name: "second.pdf" };
    await mod.addReport(report1);
    await mod.addReport(report2);
    const state = await mod.getState();
    expect(state.reports[0].id).toBe("r2");
    expect(state.reports[1].id).toBe("r1");
  });

  it("updateIntegration merges data for known integration", async () => {
    await mod.updateIntegration("googleFit", {
      connected: true,
      lastSync: "2026-03-21",
    });
    const state = await mod.getState();
    expect(state.integrations.googleFit.connected).toBe(true);
    expect(state.integrations.googleFit.lastSync).toBe("2026-03-21");
    // data key from default should still be present
    expect(state.integrations.googleFit.data).toEqual({});
  });

  it("updateIntegration with unknown name creates new entry", async () => {
    await mod.updateIntegration("fitbit", { connected: true });
    const state = await mod.getState();
    expect(state.integrations.fitbit).toEqual({ connected: true });
  });

  it("getState default state has correct shape", async () => {
    const state = await mod.getState();
    expect(state).toEqual({
      reports: [],
      integrations: {
        googleFit: { connected: false, lastSync: null, data: {} },
        appleHealth: { connected: false, lastSync: null, data: {} },
      },
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they pass**

Run:
```bash
npx vitest run tests/store/dataStore.test.js
```
Expected: 6 tests PASS.

- [ ] **Step 3: Commit**

```bash
git add tests/store/dataStore.test.js
git commit -m "test: add dataStore persistence tests with real temp files (6 tests)"
```

---

### Task 5: Google Fit Service Tests (File I/O + Mocked Fetch)

**Files:**
- Create: `tests/services/googleFitService.test.js`

This is the most complex test file. Token I/O tests use real temp files. OAuth and API tests mock `global.fetch`.

- [ ] **Step 1: Write all 8 tests**

```js
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

describe("googleFitService", () => {
  let tmpDir;
  let mod;
  const originalFetch = global.fetch;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-gfit-"));
    process.env.CHEERBUD_DATA_DIR = tmpDir;
    vi.resetModules();
    mod = await import("../../src/services/googleFitService.js");
  });

  afterEach(async () => {
    delete process.env.CHEERBUD_DATA_DIR;
    global.fetch = originalFetch;
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe("token file I/O", () => {
    it("loadTokens returns null when token file does not exist", async () => {
      const tokens = await mod.loadTokens();
      expect(tokens).toBeNull();
    });

    it("loadTokens returns parsed tokens from file", async () => {
      const tokenData = {
        accessToken: "abc123",
        refreshToken: "def456",
        expiresAt: Date.now() + 3600000,
      };
      const tokenPath = path.join(tmpDir, "google-fit-tokens.json");
      await fs.writeFile(tokenPath, JSON.stringify(tokenData), "utf8");

      const tokens = await mod.loadTokens();
      expect(tokens).toEqual(tokenData);
    });

    it("saveTokens writes tokens readable back via loadTokens", async () => {
      const tokenData = {
        accessToken: "xyz",
        refreshToken: "uvw",
        expiresAt: Date.now() + 7200000,
      };
      await mod.saveTokens(tokenData);
      const loaded = await mod.loadTokens();
      expect(loaded).toEqual(tokenData);
    });

    it("deleteTokens removes file; calling again does not throw", async () => {
      await mod.saveTokens({ accessToken: "temp" });
      await mod.deleteTokens();
      const tokens = await mod.loadTokens();
      expect(tokens).toBeNull();
      // calling again should not throw
      await expect(mod.deleteTokens()).resolves.toBeUndefined();
    });
  });

  describe("buildAuthUrl", () => {
    it("returns URL with correct OAuth params", () => {
      const url = mod.buildAuthUrl({
        clientId: "my-client-id",
        redirectUri: "http://localhost:3000/callback",
        state: "csrf-token",
      });
      expect(url).toContain("https://accounts.google.com/o/oauth2/v2/auth");
      expect(url).toContain("client_id=my-client-id");
      expect(url).toContain("redirect_uri=");
      expect(url).toContain("response_type=code");
      expect(url).toContain("scope=");
      expect(url).toContain("access_type=offline");
      expect(url).toContain("prompt=consent");
      expect(url).toContain("state=csrf-token");
    });
  });

  describe("exchangeAuthCode", () => {
    it("returns mapped tokens on success", async () => {
      const mockResponse = {
        ok: true,
        json: async () => ({
          access_token: "new-access",
          refresh_token: "new-refresh",
          expires_in: 3600,
        }),
      };
      global.fetch = vi.fn().mockResolvedValue(mockResponse);

      const beforeCall = Date.now();
      const result = await mod.exchangeAuthCode({
        code: "auth-code-123",
        clientId: "cid",
        clientSecret: "csecret",
        redirectUri: "http://localhost:3000/callback",
      });

      expect(result.accessToken).toBe("new-access");
      expect(result.refreshToken).toBe("new-refresh");
      expect(result.expiresAt).toBeGreaterThanOrEqual(beforeCall + 3600 * 1000);
      expect(global.fetch).toHaveBeenCalledOnce();
    });
  });

  describe("fetchGoogleFitSummary", () => {
    it("calls Fitness API and parses bucket response", async () => {
      const mockPayload = {
        bucket: [
          {
            startTimeMillis: String(Date.now() - 86400000),
            dataset: [
              {
                dataSourceId: "derived:com.google.step_count.delta:aggregated",
                point: [{ value: [{ intVal: 5000 }] }],
              },
              {
                dataSourceId: "derived:com.google.calories.expended:aggregated",
                point: [{ value: [{ fpVal: 1800.5 }] }],
              },
            ],
          },
        ],
      };
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockPayload,
      });

      const result = await mod.fetchGoogleFitSummary({
        accessToken: "valid-token",
      });

      expect(result.provider).toBe("googleFit");
      expect(result.syncedAt).toBeDefined();
      expect(result.totals.steps7d).toBe(5000);
      expect(result.totals.calories7d).toBe(1801); // Math.round(1800.5)
      expect(result.trend).toHaveLength(1);
      expect(result.trend[0].steps).toBe(5000);
      expect(global.fetch).toHaveBeenCalledOnce();
    });
  });

  describe("getValidAccessToken", () => {
    it("deletes tokens and returns null when refresh fails", async () => {
      // Save expired tokens to disk
      const expiredTokens = {
        accessToken: "old",
        refreshToken: "old-refresh",
        expiresAt: Date.now() - 1000, // already expired
      };
      await mod.saveTokens(expiredTokens);

      // Mock fetch to simulate refresh failure
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        text: async () => "invalid_grant",
      });

      const result = await mod.getValidAccessToken({
        clientId: "cid",
        clientSecret: "csecret",
      });

      expect(result).toBeNull();
      // Tokens should have been deleted
      const remaining = await mod.loadTokens();
      expect(remaining).toBeNull();
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they pass**

Run:
```bash
npx vitest run tests/services/googleFitService.test.js
```
Expected: 8 tests PASS.

- [ ] **Step 3: Commit**

```bash
git add tests/services/googleFitService.test.js
git commit -m "test: add Google Fit service tests — token I/O, OAuth, API parsing (8 tests)"
```

---

### Task 6: Full Test Suite Run and Final Commit

**Files:** None new — verification only.

- [ ] **Step 1: Run full test suite**

Run:
```bash
npx vitest run
```
Expected: 19 tests across 3 files, all PASS.

- [ ] **Step 2: Verify app still starts normally**

Run:
```bash
node src/server.js &
sleep 2
curl -s http://localhost:3000/api/health
kill %1
```
Expected: Health check responds normally — no regressions from the testability refactor.

- [ ] **Step 3: Final commit if any cleanup needed**

Only if there were adjustments in steps 1-2. Otherwise, all work is already committed from Tasks 1-5.
