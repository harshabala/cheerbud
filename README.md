# CheerBud Health App

A local-first health dashboard served by an Express backend and a vanilla JavaScript frontend, also packaged as a macOS desktop app with Electron.

## Features

- Gold + black themed UI
- Multi-user accounts: first-run owner setup, PIN login (4 to 6 digits, hashed with bcrypt), server-side sessions, rate limiting and an audit log
- API-driven dashboard data per user
- Health report uploads (PDF and screenshots) with text extraction (`pdf-parse`, `tesseract.js`, and `@llamaindex/liteparse` for scanned PDFs or when enhanced parsing is on); reports can be renamed or deleted
- Google Fit sync endpoint
- Apple Health sync via a bridge endpoint
- AI-generated health insights (`src/services/llmService.js`, OpenAI and Gemini endpoints) with per-user settings
- Sync status/trigger endpoints and data export/import

## Stack

Node.js (ES modules), Express 4, multer, bcrypt, Electron 33 + electron-builder, Vitest for tests. Data lives in two local SQLite files in the storage directory (`node:sqlite`, Node 22.13 or newer): `identity.db` (users, PIN hashes, settings, tokens) and `records.db` (report metadata, measurements with provenance, integration data), joined only by an opaque id. See `docs/adr/0001-split-identity-and-records-stores.md`. An older `app-state.json` and `cheerbud.db` are imported once at startup and left untouched, with copies in `backups/pre-split/`.

## Quick start

1. Install dependencies:

```bash
npm install
```

2. Configure environment variables:

```bash
cp .env.example .env
```

3. Start app:

```bash
npm run dev
```

Open `http://localhost:3000`.

The server listens on `127.0.0.1` only, so the dashboard is not reachable from other devices on your network. Set `HOST=0.0.0.0` if you deliberately want LAN access.

If port `3000` is busy, the server now automatically tries `3001`, `3002`, and so on.

If you want auto-restart on file changes, use:

```bash
npm run dev:watch
```

`dev:watch` watches only `src/` and `public/` to avoid restart loops from runtime data writes.

## Run as a macOS desktop app

Install desktop dependencies:

```bash
npm install
```

Launch as a native desktop window (no browser tab needed):

```bash
npm run desktop
```

Note: `npm run desktop` opens the packaged `CheerBud Health.app`.  
For developer-mode Electron launch, use `npm run desktop:dev`.

Build a distributable mac app bundle:

```bash
npm run desktop:pack
```

The generated `.app` is created under `dist/` (inside the mac unpacked output folder).

If packaging in `Documents/` is flaky, use the robust packer (builds in `/tmp` and copies the `.app` back):

```bash
npm run desktop:app
```

Desktop storage location:
- App state JSON and uploaded reports are saved in a writable app-data folder (not inside `.app`), under:
  - `~/Library/Application Support/CheerBud Health/storage/`

## Tests and lint

Vitest tests live in `tests/` (server routes and access control, auth, store, report parsing, LLM and sync services).

```bash
npm test
npm run lint
```

## Environment variables

Copy `.env.example` to `.env` (never commit `.env`). All variables are optional.

| Variable | Purpose |
|---|---|
| `PORT` | Port to try first (default `3000`). |
| `HOST` | Interface to listen on (default `127.0.0.1`). |
| `CHEERBUD_PEPPER` | Secret mixed into PIN hashes. Set it before creating users; changing it later invalidates existing PINs. |
| `CHEERBUD_STORAGE_DIR` | Folder for `app-state.json`, backups, logs, OCR data and uploads (default: repo root; desktop app: `~/Library/Application Support/CheerBud Health/storage`). |
| `CHEERBUD_UPLOADS_DIR` | Override for the uploads folder (default `<storage>/uploads`). |
| `CHEERBUD_SYNC_INTERVAL_MS` | iCloud backup interval (default 5 minutes). |
| `GOOGLE_FIT_ACCESS_TOKEN` | Fallback Google Fit OAuth token. |
| `APPLE_HEALTH_BRIDGE_URL`, `APPLE_HEALTH_BRIDGE_KEY` | Fallback Apple Health bridge settings. |
| `OPENAI_API_KEY`, `GEMINI_API_KEY` | Fallback keys for AI insights when a user has not saved their own. |

## API endpoints

Most `/api` routes require a logged-in session.

- `GET /api/health` - health check
- `GET /api/setup/status`, `POST /api/setup/owner` - first-run owner setup
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session` - authentication
- `GET/POST /api/users`, `GET/PATCH /api/users/me`, `PATCH/DELETE /api/users/:id` - user management
- `GET /api/dashboard` - dashboard summary + trend + reports + integration status
- `GET /api/reports` - list uploaded reports
- `PATCH /api/reports/:id`, `DELETE /api/reports/:id` - update or delete a report (deleting also removes the file)
- `GET /uploads/:userId/:file` - download a report file (only the owning user's session)
- `GET/PATCH /api/insights/settings`, `POST /api/insights/generate`, `GET /api/insights/latest` - AI insights
- `GET /api/sync/status`, `PATCH /api/sync/settings`, `POST /api/sync/trigger` - sync controls
- `GET /api/export`, `POST /api/import` - data export and import
- `POST /api/reports/upload` - upload health report (`multipart/form-data` with `report` field)
- `POST /api/integrations/google-fit/sync` - sync Google Fit data (`accessToken` in JSON body or `GOOGLE_FIT_ACCESS_TOKEN` env)
- `POST /api/integrations/apple-health/sync` - sync Apple Health bridge data (`bridgeUrl`, optional `apiKey`)

## Integration notes

### Google Fit

Provide an OAuth access token with Fitness API scopes, then call the sync endpoint.

### Apple Health

Web apps do not have direct access to Apple HealthKit cloud data. This app expects a bridge endpoint that returns normalized JSON at:

`GET {bridgeUrl}/summary?range=7d`

Expected JSON shape:

```json
{
  "steps7d": 52000,
  "calories7d": 3400,
  "sleepAvgHours": 7.2,
  "trend": [
    { "date": "2026-03-10", "steps": 8100, "calories": 510 }
  ]
}
```

## Storage

Everything lives under the storage folder (see `CHEERBUD_STORAGE_DIR`):

- `app-state.json` plus rotating `backups/` (never commit these)
- `uploads/<userId>/` for report files
- `logs/app.log` for the audit log (logins, failed logins, user changes, export/import)
- `ocr-cache/` for OCR language data. The first image upload downloads English OCR data (about 5 MB) from the tesseract.js CDN. PDFs, including scanned PDFs (read with LiteParse's bundled OCR), are parsed fully offline.

## Security notes

- Report files are served only to the signed-in owner; there is no public `/uploads` folder.
- PINs are bcrypt-hashed with a pepper. After 5 wrong PINs an account locks for 30 seconds, doubling with each further failure up to 15 minutes, on top of a per-IP limit of 10 attempts per minute.
- Stored AI API keys are never sent back to the browser.
- Sessions live in server memory and end when the server restarts.

## Project structure

```
src/server.js        Config, shared context, middleware order, startServer()
src/routes/          One module per area (setup, auth, users, reports, integrations, insights, sync)
src/http/            Security headers, rate-limit and error-handling middleware
src/setupState.js    First-run / legacy-import detection
src/syncScheduler.js iCloud sync config and timer
src/auth/            PIN hashing, sessions, rate limiting, audit log, middleware
src/services/        Google Fit, Apple Health bridge, LLM insights, report analysis, sync
src/store/           JSON data store with lockfile
public/              Frontend (index.html, app.js, src/, styles.css)
electron/main.cjs    Desktop shell
tests/               Vitest tests
docs/superpowers/    Design specs and plans
```

## Branches

`legacy/code-copy-*` branches are preserved snapshots; do not delete them.

## License

No license file is included; all rights reserved by the owner unless stated otherwise.
