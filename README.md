# CheerBud Health App

A local-first health dashboard served by an Express backend and a vanilla JavaScript frontend, also packaged as a macOS desktop app with Electron.

## Features

- Warm editorial UI with keyboard and screen-reader support (self-hosted fonts, no third-party requests)
- Multi-user accounts: first-run owner setup, PIN login (4 to 6 digits, peppered bcrypt), in-memory server-side sessions, escalating per-account lockout, per-IP and per-user rate limits and an audit log
- API-driven dashboard data per user
- Health report uploads (PDF and screenshots) with text extraction (`pdf-parse`, `tesseract.js`, optional `@llamaindex/liteparse`); reports can be renamed or deleted
- Google Fit sync endpoint
- Apple Health sync via a bridge endpoint
- AI-generated health insights (`src/services/llmService.js`, OpenAI and Gemini endpoints) with per-user settings
- Sync status/trigger endpoints and data export/import

## Stack

Node.js (ES modules), Express 4, multer, bcrypt, Electron 33 + electron-builder, Vitest for tests. State is stored in JSON files (no database).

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

## Tests

Vitest tests live in `tests/` (auth, store, validation, security, scripts, server flows).

```bash
npm test          # run once
npm run lint      # ESLint
npm run check     # lint + tests
npm run audit:prod
```

## Environment variables

Copy `.env.example` to `.env` (never commit `.env`). Every variable is documented in `.env.example`. The important ones: `CHEERBUD_PEPPER` (set a unique 32+ character secret before creating users), `CHEERBUD_STORAGE_DIR`, `CHEERBUD_HOST` (default `127.0.0.1`), `CHEERBUD_TRUST_PROXY`, `CHEERBUD_ALLOWED_HOSTS`. Run `npm run preflight` to check your configuration.

## Production

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) (Docker, reverse proxy, backups, runbook), [SECURITY.md](SECURITY.md), [PRIVACY.md](PRIVACY.md), [ARCHITECTURE.md](ARCHITECTURE.md) and [CHANGELOG.md](CHANGELOG.md).

```bash
docker build -t cheerbud .
docker run -d -p 3000:3000 -v cheerbud-data:/data -e CHEERBUD_PEPPER="$(openssl rand -hex 32)" cheerbud
```

Backups: `npm run backup` and `npm run restore -- <backup-dir>`.

## API endpoints

Most `/api` routes require a logged-in session.

- `GET /api/health` - liveness/readiness (version, uptime, storage and state checks; 503 when degraded)
- `GET /api/setup/status`, `POST /api/setup/owner` - first-run owner setup
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session` - authentication
- `GET/POST /api/users`, `GET/PATCH /api/users/me`, `PATCH/DELETE /api/users/:id` - user management
- `GET /api/dashboard` - dashboard summary + trend + reports + integration status
- `GET /api/reports` - list uploaded reports
- `GET /api/reports/:id/file` - download a report file (owner only; there is no public `/uploads`)
- `PATCH /api/reports/:id`, `DELETE /api/reports/:id` - update notes or delete a report (and its file)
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

All runtime data lives under the storage directory (`CHEERBUD_STORAGE_DIR`, default the repository root, `/data` in Docker, the Electron user-data folder on desktop) and is never committed:

- `app-state.json` - users, reports, integrations (mode 0600), plus `backups/` (last 5 automatic copies)
- `uploads/<userId>/` - uploaded report files
- `logs/app.log` - audit log (rotated at 5 MB, 3 files kept)

## Project structure

```
src/server.js        Express app and routes
src/auth/            PIN hashing, sessions, rate limiting, audit log, middleware
src/lib/             Logger (redacting), validators, security headers
src/services/        Google Fit, Apple Health bridge, LLM insights, report analysis, sync
src/store/           JSON data store with lockfile
public/              Frontend (index.html, app.js, src/, styles.css)
electron/main.cjs    Desktop shell (sandboxed, navigation/permissions locked down)
scripts/             backup, restore, preflight
tests/               Vitest tests
docs/superpowers/    Design specs and plans
```

## Branches

`legacy/code-copy-*` branches are preserved snapshots; do not delete them.

## License

No license file is included; all rights reserved by the owner unless stated otherwise.
