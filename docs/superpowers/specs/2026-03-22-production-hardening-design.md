# CheerBud — Production Hardening

**Date:** 2026-03-22
**Status:** Approved
**Scope:** Security, error handling, env validation, logging, response standardization

## Overview

Harden CheerBud for production use as a paid product. Five improvements: security middleware, robust error handling, startup env validation, structured logging, and consistent API response shapes.

## Task 2: Input Validation & Security Hardening

### Dependencies
- `express-rate-limit` — rate limiting
- `helmet` — security headers
- `cors` — cross-origin configuration

### Changes

**Create `src/middleware/security.js`:**
- Export `helmetMiddleware` — helmet with sensible defaults
- Export `corsMiddleware` — cors configured via `ALLOWED_ORIGINS` env var (comma-separated), defaults to same-origin
- Export `apiLimiter` — 100 requests/min on `/api/` routes
- Export `authLimiter` — 10 requests/min on auth endpoints (`/api/integrations/google-fit/auth`, `/api/integrations/google-fit/callback`)

**Modify `src/server.js`:**
- Apply helmet and cors as top-level middleware
- Apply `apiLimiter` to `/api/` routes
- Apply `authLimiter` to auth-specific routes
- Sanitize `req.body.notes` in report upload — strip HTML tags via simple regex replace (`/<[^>]*>/g, ""`)

### .env.example additions
```
ALLOWED_ORIGINS=http://localhost:3000
```

## Task 3: Error Handling Improvements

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
- Improve global error handler: log error with stack trace, distinguish operational vs programming errors, return 500 for unexpected errors
- The apple-health ingest route currently uses `.then()` instead of async/await — convert to async/await wrapped in catchAsync

## Task 4: Environment Variable Validation

**Create `src/utils/validateEnv.js`:**
- `validateEnv()` function called at startup before `startServer()`
- Required: `PORT` (with default 3000, so just validate it's a number if set)
- Warn if missing: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `APPLE_HEALTH_INGEST_KEY`
- Log which integrations are available based on configured vars
- Never fail-fast for optional vars — just warn. The app should start even without Google/Apple configured.

## Task 5: Structured Logging

**Create `src/utils/logger.js`:**
```js
const levels = { info: "INFO", warn: "WARN", error: "ERROR" };

function log(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...meta
  };
  const fn = level === "ERROR" ? console.error : level === "WARN" ? console.warn : console.log;
  fn(JSON.stringify(entry));
}

export const logger = {
  info: (msg, meta) => log("INFO", msg, meta),
  warn: (msg, meta) => log("WARN", msg, meta),
  error: (msg, meta) => log("ERROR", msg, meta),
};
```

**Modify `src/server.js`:**
- Replace all `console.log/warn/error` with `logger.info/warn/error`
- Add request logging: log method + path for each API request (simple middleware, not a full morgan setup)

## Task 6: API Response Standardization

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
- Update all `fetch` response handlers to read from `response.data.*` instead of `response.*`
- This is a breaking change to the API — frontend must be updated in the same commit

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
- HTTPS/TLS (handled at deployment layer)
- Database migration
- Frontend security (CSP fine-tuning, etc.)
