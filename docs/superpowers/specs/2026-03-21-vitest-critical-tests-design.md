# CheerBud — Critical Path Tests with Vitest

**Date:** 2026-03-21
**Status:** Approved
**Scope:** Unit tests for critical service and store modules

## Overview

Add a Vitest test suite covering the riskiest code paths in CheerBud: token file management, health data validation, and state persistence. This is the first testing effort for the project — focused on ~15 tests across 3 modules.

## Decisions

- **Test runner:** Vitest (native ESM support, matches project's `"type": "module"`)
- **Coverage scope:** Critical paths only — `googleFitService`, `appleHealthService`, `dataStore`
- **File I/O strategy:** Real temp directories for file-based tests (`fs.mkdtemp`), cleaned up in `afterEach`
- **Network mocking:** `vi.fn()` / `vi.mock()` for `global.fetch` (Google Fit API calls only)
- **No route/integration tests** in this phase

## Testability Refactor

Both `googleFitService.js` and `dataStore.js` hardcode file paths using `__dirname`:

```js
// googleFitService.js
const TOKEN_PATH = path.resolve(__dirname, "../../data/google-fit-tokens.json");
const DATA_DIR = path.resolve(__dirname, "../../data");

// dataStore.js
const stateFilePath = path.resolve(__dirname, "../../data/app-state.json");
```

**Change:** Make paths configurable via optional parameters or module-level setter functions so tests can point to temp directories. Default behavior stays the same — no changes to production code paths.

### Approach: Environment variable override

Add a `CHEERBUD_DATA_DIR` env var check. If set, both modules use that directory instead of the default `../../data`. This requires minimal code change and no API signature changes.

```js
// Shared pattern for both modules:
const DATA_DIR = process.env.CHEERBUD_DATA_DIR
  || path.resolve(__dirname, "../../data");
```

Tests set `process.env.CHEERBUD_DATA_DIR` to a temp directory before importing the modules.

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

### `googleFitService.test.js` (~6 tests)

Uses real temp files for token I/O, mocked `fetch` for API calls.

| # | Test | Type |
|---|------|------|
| 1 | `loadTokens` returns null when token file doesn't exist | File I/O |
| 2 | `loadTokens` returns parsed tokens from file | File I/O |
| 3 | `saveTokens` writes tokens, readable back via `loadTokens` | File I/O |
| 4 | `deleteTokens` removes file; calling again doesn't throw | File I/O |
| 5 | `buildAuthUrl` returns URL with correct OAuth params | Pure logic |
| 6 | `fetchGoogleFitSummary` calls Fitness API, parses bucket response | Mocked fetch |

### `appleHealthService.test.js` (~5 tests)

Pure logic — no file I/O or mocking needed.

| # | Test | Type |
|---|------|------|
| 1 | Rejects payload missing required fields | Validation |
| 2 | Rejects payload with invalid types (strings instead of numbers) | Validation |
| 3 | Rejects payload with negative values | Validation |
| 4 | Accepts valid payload, returns normalized format | Normalization |
| 5 | Validates trend array items (date format, numeric fields) | Validation |

### `dataStore.test.js` (~4 tests)

Uses real temp files for state persistence.

| # | Test | Type |
|---|------|------|
| 1 | `getState` returns default state when file doesn't exist | File I/O |
| 2 | `saveState` + `getState` round-trip works | File I/O |
| 3 | `addReport` prepends report to state | File I/O |
| 4 | `updateIntegration` merges integration data | File I/O |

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

**New file:**
- `vitest.config.js` — minimal config (test directory, environment)

## Out of Scope

- Route / integration tests (supertest)
- Coverage thresholds
- CI pipeline setup
- Frontend tests
