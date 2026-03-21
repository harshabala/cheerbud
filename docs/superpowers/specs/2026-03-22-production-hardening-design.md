# CheerBud — Production Hardening

**Date:** 2026-03-22
**Status:** Approved
**Scope:** Security, error handling, env validation, logging, response standardization

## Overview

Harden CheerBud for production use as a paid product. Five improvements: security middleware, robust error handling, startup env validation, structured logging, and consistent API response shapes.

## Task 1: Input Validation & Security Hardening

### Dependencies
- `express-rate-limit` — rate limiting
- `helmet` — security headers
- `cors` — cross-origin configuration

### Changes

**Create `src/middleware/security.js`:**
- Export `helmetMiddleware` — helmet with sensible defaults
- Export `corsMiddleware` — cors configured via `ALLOWED_ORIGINS` env var (comma-separated). When unset, blocks all cross-origin requests (`origin: false`).
- Export `apiLimiter` — 100 requests/min on `/api/` routes
- Export `authLimiter` — 10 requests/min on auth endpoints

**Modify `src/server.js`:**
- Apply helmet and cors as top-level middleware
- Apply `apiLimiter` to `/api/` routes
- Apply `authLimiter` to auth-specific routes
- Sanitize `req.body.notes` in report upload — reject if it contains HTML tags (validation, not stripping). Return 400 with clear error message.
- Upload size limit: keep at 15 MB (appropriate for PDF lab reports with images)

### Known risks
- `pendingOAuthState` is an in-memory singleton — only supports one concurrent OAuth flow. Acceptable for single-user local use during validation phase. Must be refactored to session-based or Map-based storage before multi-user deployment.

### .env.example additions
```
ALLOWED_ORIGINS=http://localhost:3000
```

## Task 2: Error Handling Improvements

**Create `src/utils/catchAsync.js`:**
```js
export function catchAsync(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
```

**Modify `src/server.js`:**
- Wrap all async route handlers with `catchAsync()`
- Remove inner try/catch blocks from routes that are wrapped with catchAsync — let errors propagate to the global error handler. Exception: routes that need to handle errors differently (e.g., Google Fit callback returns redirects on error, not JSON) keep their own try/catch.
- Improve global error handler: log error with stack trace, return 500 for unexpected errors, hide stack traces in production (`NODE_ENV=production`)
- Move global error handler AFTER the catch-all `app.get("*")` route (Express requires error middleware after all routes)
- The apple-health ingest route currently uses `.then()` instead of async/await — convert to async/await wrapped in catchAsync

## Task 3: Environment Variable Validation

**Create `src/utils/validateEnv.js`:**
- `validateEnv()` function called at startup before `startServer()`
- Required: `PORT` (with default 3000, so just validate it's a number if set)
- Warn if missing: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
- Warn with security note if `APPLE_HEALTH_INGEST_KEY` is unset (endpoint accepts unauthenticated requests)
- Log which integrations are available based on configured vars
- Never fail-fast for optional vars — just warn. The app should start even without Google/Apple configured.

## Task 4: Structured Logging

**Create `src/utils/logger.js`:**
```js
function formatLog(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(Object.keys(meta).length > 0 ? meta : {}),
  };
  return JSON.stringify(entry);
}

export const logger = {
  info(message, meta) { console.log(formatLog("INFO", message, meta)); },
  warn(message, meta) { console.warn(formatLog("WARN", message, meta)); },
  error(message, meta) { console.error(formatLog("ERROR", message, meta)); },
};
```

**Modify `src/server.js`:**
- Replace all `console.log/warn/error` with `logger.info/warn/error`
- Add request logging: log method + path for each API request (simple middleware)

## Task 5: API Response Standardization

**Consistent envelope for all endpoints:**

Success:
```json
{ "success": true, "data": { ... } }
```

Error:
```json
{ "success": false, "error": "Human-readable message" }
```

**Endpoints to update:**

| Endpoint | Current Response | New Response |
|----------|-----------------|--------------|
| `GET /api/health` | `{ status, timestamp }` | `{ success: true, data: { status, timestamp } }` |
| `GET /api/dashboard` | `{ summary, trend, ... }` | `{ success: true, data: { summary, trend, ... } }` |
| `GET /api/reports` | `{ reports }` | `{ success: true, data: { reports } }` |
| `POST /api/reports/upload` | `{ report }` | `{ success: true, data: { report } }` |
| `POST .../sync` | `{ integration }` | `{ success: true, data: { integration } }` |
| `POST .../disconnect` | `{ ok: true }` | `{ success: true, data: {} }` |
| `POST .../ingest` | `{ integration }` | `{ success: true, data: { integration } }` |
| All errors | `{ error: "..." }` | `{ success: false, error: "..." }` |

**Modify `public/app.js`:**
- Update `requestJson()` helper to unwrap the envelope centrally — return `payload.data` instead of `payload`. All downstream callers (dashboard, reports, integrations) already use properties like `data.summary`, so they work unchanged.
- Update the upload form handler (which bypasses `requestJson` and uses `fetch` directly) to handle the new envelope.
- This is a breaking change to the API — frontend must be updated in the same commit as the backend.

## File Map

| Action | File | Responsibility |
|--------|------|---------------|
| Create | `src/middleware/security.js` | Helmet, CORS, rate limiters |
| Create | `src/utils/catchAsync.js` | Async error wrapper |
| Create | `src/utils/validateEnv.js` | Startup env validation |
| Create | `src/utils/logger.js` | Structured JSON logging |
| Modify | `src/server.js` | Apply all middleware, wrap handlers, standardize responses |
| Modify | `public/app.js` | Update response parsing for new envelope |
| Modify | `package.json` | Add helmet, cors, express-rate-limit |
| Modify | `.env.example` | Add ALLOWED_ORIGINS |

## Out of Scope

- Authentication/authorization system
- Session-based OAuth state (flagged as known risk, deferred to multi-user phase)
- HTTPS/TLS (handled at deployment layer)
- Database migration
- Frontend security (CSP fine-tuning, etc.)
- `NODE_ENV`-based configuration beyond error detail visibility
