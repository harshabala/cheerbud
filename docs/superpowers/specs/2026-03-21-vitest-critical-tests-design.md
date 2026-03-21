# CheerBud — Critical Path Tests with Vitest

**Date:** 2026-03-21
**Status:** Approved
**Scope:** Unit tests for critical service and store modules

## Overview

Add a Vitest test suite covering the riskiest code paths in CheerBud: token file management, OAuth token exchange/refresh, health data validation, and state persistence. This is the first testing effort for the project — ~19 tests across 3 modules.

## Decisions

- **Test runner:** Vitest (native ESM support, matches project's `"type": "module"`)
- **Coverage scope:** Critical paths only — `googleFitService`, `appleHealthService`, `dataStore`
- **File I/O strategy:** Real temp directories for file-based tests (`fs.mkdtemp`), cleaned up in `afterEach`
- **Network mocking:** `vi.fn()` / `vi.mock()` for `global.fetch` (Google Fit API calls only)
- **No route/integration tests** in this phase

## Testability Refactor

Both `googleFitService.js` and `dataStore.js` hardcode file paths at module top level using `__dirname`. These must be derived from a configurable data directory.

### Complete refactor for `googleFitService.js`:

```js
const DATA_DIR = process.env.CHEERBUD_DATA_DIR
  || path.resolve(__dirname, "../../data");
const TOKEN_PATH = path.join(DATA_DIR, "google-fit-tokens.json");
```

### Complete refactor for `dataStore.js`:

```js
const DATA_DIR = process.env.CHEERBUD_DATA_DIR
  || path.resolve(__dirname, "../../data");
const stateFilePath = path.join(DATA_DIR, "app-state.json");
```

Both `TOKEN_PATH` and `stateFilePath` are derived from `DATA_DIR` — changing the env var changes all paths.

### ESM Module Caching Strategy

ESM modules are cached after first import. Since each test file needs its own temp directory, tests must use `vi.resetModules()` and dynamic `import()` to get a fresh module instance with the correct env var:

```js
let mod;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-test-"));
  process.env.CHEERBUD_DATA_DIR = tmpDir;
  vi.resetModules();
  mod = await import("../../src/store/dataStore.js");
});

afterEach(async () => {
  delete process.env.CHEERBUD_DATA_DIR;
  await fs.rm(tmpDir, { recursive: true, force: true });
});
```

## Test Structure

```
tests/
├── services/
│   ├── googleFitService.test.js
│   └── appleHealthService.test.js
└── store/
    └── dataStore.test.js
```

## Test Cases

### `googleFitService.test.js` (~8 tests)

Uses real temp files for token I/O, mocked `fetch` for API calls.

| # | Test | Type |
|---|------|------|
| 1 | `loadTokens` returns null when token file doesn't exist | File I/O |
| 2 | `loadTokens` returns parsed tokens from file | File I/O |
| 3 | `saveTokens` writes tokens (even when data dir doesn't exist yet), readable back via `loadTokens` | File I/O |
| 4 | `deleteTokens` removes file; calling again doesn't throw | File I/O |
| 5 | `buildAuthUrl` returns URL with correct OAuth params | Pure logic |
| 6 | `exchangeAuthCode` returns mapped tokens on success | Mocked fetch |
| 7 | `fetchGoogleFitSummary` calls Fitness API, parses bucket response | Mocked fetch |
| 8 | `getValidAccessToken` deletes tokens and returns null when refresh fails | Mocked fetch + File I/O |

### `appleHealthService.test.js` (~5 tests)

Pure logic — no file I/O or mocking needed.

| # | Test | Type |
|---|------|------|
| 1 | Rejects payload missing required fields | Validation |
| 2 | Rejects payload with invalid types (strings instead of numbers) | Validation |
| 3 | Rejects payload with negative top-level values (steps7d, calories7d, sleepAvgHours) | Validation |
| 4 | Accepts valid payload, returns normalized format with provider and syncedAt | Normalization |
| 5 | Validates trend array items (date format YYYY-MM-DD, numeric steps/calories) | Validation |

### `dataStore.test.js` (~6 tests)

Uses real temp files for state persistence.

| # | Test | Type |
|---|------|------|
| 1 | `getState` returns default state when file doesn't exist | File I/O |
| 2 | `saveState` + `getState` round-trip works | File I/O |
| 3 | `addReport` prepends report to state | File I/O |
| 4 | `updateIntegration` merges integration data for known integration | File I/O |
| 5 | `updateIntegration` with unknown name creates new entry | File I/O |
| 6 | `getState` default state has correct shape (reports array, googleFit, appleHealth integrations) | File I/O |

## Vitest Config

```js
// vitest.config.js
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.js"],
  },
});
```

Environment defaults to `node` which is correct for this backend project.

## Package Changes

**New devDependencies:**
- `vitest`

**New scripts in `package.json`:**
```json
{
  "test": "vitest run",
  "test:watch": "vitest"
}
```

## Out of Scope

- Route / integration tests (supertest)
- Coverage thresholds
- CI pipeline setup
- Frontend tests
