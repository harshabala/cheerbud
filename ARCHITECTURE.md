# Architecture

CheerBud is a single Node process: an Express 4 API plus static frontend, optionally wrapped by Electron. There is no database; state is one JSON document.

```
Browser / Electron window
   |  x-session-id header (no cookies)
   v
Express app (src/server.js)
   host guard -> security headers -> body parsers (256kb; 25mb on /api/import)
   -> public routes (/api/health, /api/setup/*, /api/auth/*)
   -> session gate + per-user rate limit (all other /api routes)
   -> route handlers -> validators (src/lib/validate.js)
   -> data store (src/store/dataStore.js) -> app-state.json (+ backups/)
                                          -> uploads/<userId>/
   services: report analysis (pdf-parse, tesseract.js, liteparse), Google Fit, Apple Health bridge, LLM insights, iCloud folder sync
```

## Modules

- `src/server.js` - routes, error handling, startup/shutdown. Async handler errors are forwarded to the central error handler (4xx mapped, everything else a generic 500 plus a structured log line).
- `src/auth/` - `pin.js` (peppered bcrypt, cost 12), `sessionStore.js` (in-memory, 30 min idle / 8 h absolute), `rateLimit.js` (sliding window, pruned), `middleware.js`, `auditLog.js` (JSON lines, rotated).
- `src/store/dataStore.js` - state v2 (`users`, `userData`, `metadata`). Every mutation runs through an in-process queue (no lost updates), is validated, takes a cross-process lockfile, writes a backup, then replaces the file atomically (tmp + fsync + rename). A corrupt state file is recovered from the newest valid backup.
- `src/lib/` - `logger.js` (JSON logs, key-based redaction), `validate.js` (input and state-document validation), `security.js` (CSP and friends, optional Host allow-list).
- `public/` - vanilla JS. `app.js` bootstraps, `src/login.js`, `src/header.js`, `src/onboarding.js`, `src/insights.js` are loaded as ES modules.
- `electron/main.cjs` - starts the server on a random loopback port with storage under the user-data folder and opens a sandboxed window.
- `scripts/` - `backup.mjs`, `restore.mjs`, `preflight.mjs`.

## Decisions

- Header-based sessions instead of cookies: no ambient credentials, so CSRF does not apply; the CSP (no inline script, no third-party origins) protects the token held in `localStorage`. No CORS headers are sent, so cross-origin pages cannot read responses.
- Sessions are in memory: a restart signs everyone out. This keeps secrets off disk and is acceptable for a single-node household app.
- The server binds to loopback by default; exposing it requires `CHEERBUD_HOST` and should be done behind a TLS reverse proxy.
- State versions: v1 (single user) is migrated on first owner setup; v2 is current.
