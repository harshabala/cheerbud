# CheerBud Health

> A local-first health dashboard: upload your lab reports, see what changed since last time, and keep it all on your Mac.

![Node.js 22.13+](https://img.shields.io/badge/node-%E2%89%A522.13-339933?logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-gray)

![The "What changed" screen with synthetic demo data](docs/screenshots/dashboard.png)

<!-- TODO: add a short demo GIF of uploading a report and opening its trend. -->

## What it does

- Reads lab reports (PDFs and photos) on your machine and turns each value into a time series, with the reference range printed on the report and where on the page it came from.
- Shows a "What changed" first screen and per-measure trend charts, so a new report is compared with the previous one without you asking.
- Keeps everything local: an Express server on `127.0.0.1`, two SQLite files, and an optional Electron wrapper for macOS. Nothing diagnoses; ranges are only the ones printed on your reports.

## Features

| Area | What is there |
|---|---|
| Accounts | First-run owner setup, up to 6 users, PIN login (4 to 6 digits, bcrypt with a pepper), server-side sessions, lockout and rate limiting, audit log |
| Family profiles | One owner manages records for family members, each with their own timeline, without separate logins |
| Report import | Upload PDFs and images (PDF, PNG, JPEG, WebP, HEIC); text extraction with `pdf-parse`, `tesseract.js` and `@llamaindex/liteparse` for scanned PDFs; bulk import of every PDF in a folder, skipping duplicates by content hash |
| Lab extraction | Tabular lab rows mapped to a local catalogue of tests (`src/catalogue/catalogue.json`) with unit conversions, printed reference ranges and page/line provenance; uncertain rows are kept for confirmation, never guessed |
| Charts | "What changed" screen, trend lines with the printed range shaded, and a provenance table per measure; hand-drawn SVG, no chart library or network |
| Timeline | Medications, supplements and life events entered by hand and drawn on the trends |
| Integrations | Apple Health through a bridge endpoint; Google Fit sync endpoint |
| AI insights (optional, off by default) | OpenAI, Gemini or a local Ollama model, with the user's own key; insights are asked to cite the report, date and value for every claim |
| Backup | Export/import, and optional iCloud Drive sync of the identity and records stores |

## Quick start

Requires Node.js 22.13 or newer (it uses `node:sqlite`).

```bash
npm install
cp .env.example .env   # optional; set CHEERBUD_PEPPER before creating users
npm run dev
```

Open `http://localhost:3000` and create the owner account. If port 3000 is busy the server tries 3001, 3002 and so on.

The server listens on `127.0.0.1` only. Set `HOST=0.0.0.0` only if you deliberately want LAN access (plain HTTP; see [SECURITY.md](SECURITY.md)).

To explore with invented data instead of your own, seed a throwaway storage folder (demo user PIN `1234`; use the same pepper for both commands):

```bash
CHEERBUD_PEPPER=demo-pepper node scripts/seed-synthetic-demo.js /tmp/cheerbud-demo
CHEERBUD_PEPPER=demo-pepper CHEERBUD_STORAGE_DIR=/tmp/cheerbud-demo npm run dev
```

`npm run dev:watch` restarts on changes to `src/` and `public/` only, to avoid loops from runtime data writes.

### Run as a macOS desktop app

```bash
npm run desktop:dev    # Electron window in developer mode
npm run desktop:pack   # unpacked .app under dist/
npm run desktop:app    # robust packer: builds in /tmp and copies the .app back to dist/
npm run desktop        # opens the packaged "CheerBud Health.app" (builds it first if missing)
```

The desktop app keeps its data in `~/Library/Application Support/CheerBud Health/storage/`, not inside the `.app`. The build is not signed.

## Architecture

```mermaid
flowchart LR
  subgraph Mac["Your Mac (127.0.0.1)"]
    UI["Browser or Electron window<br/>public/ (vanilla JS, SVG charts)"]
    subgraph Server["Express server (src/server.js)"]
      MW["Security headers, sessions,<br/>rate limits, profile ownership"]
      R["Routes: setup, auth, users, profiles,<br/>reports, measures, events, insights,<br/>integrations, sync"]
      X["Report analysis<br/>pdf-parse, tesseract.js, LiteParse<br/>+ lab extractor + catalogue"]
    end
    ID[("identity.db<br/>users, PIN hashes, settings")]
    REC[("records.db<br/>reports, observations, provenance")]
    UP["uploads/ (report files)"]
  end
  UI -->|"x-session-id"| MW --> R
  R --> X
  R --> ID
  R --> REC
  R --> UP
  R -. "opt-in" .-> AI["OpenAI / Gemini / local Ollama"]
  R -. "opt-in" .-> INT["Apple Health bridge, Google Fit"]
  R -. "opt-in" .-> IC["iCloud Drive backup"]
```

Users and health records live in two separate SQLite files joined only by an opaque id, so either can be synced or exported on its own; see [ADR 0001](docs/adr/0001-split-identity-and-records-stores.md). An older `app-state.json` or `cheerbud.db` is imported once at startup and left untouched, with copies in `backups/`.

```
src/server.js        Config, shared context, middleware order, startServer()
src/routes/          One module per area; each exports registerXRoutes(app, ctx)
src/auth/            PIN hashing, sessions, rate limiting, audit log, profile ownership
src/http/            Security headers and error-handling middleware
src/store/           identity.db and records.db stores, migrations
src/services/        Report analysis, lab extraction, changes, LLM insights, integrations, sync
src/catalogue/       Catalogue of measurable tests, units and conversions
public/              Frontend (index.html, app.js, src/, styles.css, bundled fonts)
electron/main.cjs    Desktop shell
tests/               Vitest tests (server, auth, store, services, frontend render tests)
docs/                ADRs, plans, screenshots; design/ holds the design-system capture
```

## Tech stack

| Layer | Choice |
|---|---|
| Server | Node.js 22.13+ (ES modules), Express 5, multer |
| Storage | `node:sqlite` (`identity.db`, `records.db`), files for uploads |
| Auth | bcrypt PIN hashes with a pepper, in-memory sessions |
| Parsing | `pdf-parse`, `tesseract.js`, `@llamaindex/liteparse` |
| Frontend | Vanilla JavaScript, hand-drawn SVG charts, bundled Plus Jakarta Sans and Instrument Serif |
| Desktop | Electron + electron-builder (macOS) |
| Tests | Vitest, ESLint |

## Configuration

Copy `.env.example` to `.env` (never commit `.env`). All variables are optional.

| Variable | Purpose |
|---|---|
| `PORT` | Port to try first (default `3000`). |
| `HOST` | Interface to listen on (default `127.0.0.1`). |
| `CHEERBUD_PEPPER` | Secret mixed into PIN hashes. Set it before creating users; changing it later invalidates existing PINs. Without it a built-in development value is used. |
| `CHEERBUD_STORAGE_DIR` | Folder for databases, backups, logs, OCR data and uploads (default: repo root; desktop app: `~/Library/Application Support/CheerBud Health/storage`). |
| `CHEERBUD_UPLOADS_DIR` | Override for the uploads folder (default `<storage>/uploads`). |
| `CHEERBUD_SYNC_INTERVAL_MS` | iCloud backup interval (default 5 minutes). |
| `GOOGLE_FIT_ACCESS_TOKEN` | Fallback Google Fit OAuth token. |
| `APPLE_HEALTH_BRIDGE_URL`, `APPLE_HEALTH_BRIDGE_KEY` | Fallback Apple Health bridge settings. |
| `OPENAI_API_KEY`, `GEMINI_API_KEY` | Fallback keys for AI insights when a user has not saved their own. |
| `OLLAMA_URL` | Chat endpoint for the local model option (default `http://127.0.0.1:11434/api/chat`). |

## API

Everything except health, setup and login needs an `x-session-id` header. Profile-scoped routes accept `profileId` (query, body or `x-profile-id` header) for a family profile the caller owns.

- `GET /api/health` - health check
- `GET /api/setup/status`, `POST /api/setup/owner` - first-run owner setup
- `GET /api/auth/users`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session` - login
- `GET/POST /api/users`, `GET/PATCH /api/users/me`, `PATCH/DELETE /api/users/:id` - user management
- `GET/POST /api/profiles`, `DELETE /api/profiles/:id` - family profiles
- `GET /api/dashboard` - summary, trend, recent reports and integration status
- `GET /api/reports`, `POST /api/reports/upload` (`multipart/form-data`, field `report`), `POST /api/reports/bulk-import`, `PATCH/DELETE /api/reports/:id`
- `GET /uploads/:userId/:file` - download a report file (owner's session only)
- `GET /api/changes`, `GET /api/measures`, `GET /api/measures/:id/series` - what changed and time series
- `GET/POST /api/timeline-events`, `DELETE /api/timeline-events/:id` - medications, supplements, life events
- `GET/PATCH /api/insights/settings`, `POST /api/insights/generate`, `GET /api/insights/latest` - AI insights
- `POST /api/integrations/google-fit/sync`, `POST /api/integrations/apple-health/sync`
- `GET /api/sync/status`, `PATCH /api/sync/settings`, `POST /api/sync/trigger`, `GET /api/export`, `POST /api/import`, `GET /api/storage/status`

### Apple Health bridge

Web apps cannot read HealthKit directly. CheerBud expects a bridge that returns normalised JSON at `GET {bridgeUrl}/summary?range=7d`:

```json
{
  "steps7d": 52000,
  "calories7d": 3400,
  "sleepAvgHours": 7.2,
  "trend": [{ "date": "2026-03-10", "steps": 8100, "calories": 510 }]
}
```

### Storage and network use

Everything lives under the storage folder: `identity.db`, `records.db`, `backups/`, `uploads/<userId>/`, `logs/app.log` (audit log) and `ocr-cache/`. OCR language data is downloaded on first use: English data for images (about 5 MB, tesseract.js CDN) and for scanned PDFs (LiteParse, from GitHub). Your reports themselves are not sent anywhere unless you turn on an AI provider or a sync.

## Tests and lint

```bash
npm test
npm run lint
```

Vitest covers server routes and access control, auth, the stores and migrations, report parsing and lab extraction, the LLM and sync services, and fake-DOM render tests for the charts and reports views. CI runs both on every pull request.

## Status and roadmap

CheerBud is a working personal project, still in progress. Screens and screenshots use synthetic demo data; real reports have not yet been run through the extraction test set.

Done:
- Local catalogue of tests and unit conversions with cited sources.
- Lab extraction with printed ranges and provenance (synthetic test set: 71 of 71 values correct).
- Split SQLite stores with one-time migration; "What changed" screen and trend charts.
- Bulk folder import, family profiles, medication and life-event timeline.

Next (from [the North Star plan](docs/plans/2026-11-13-north-star.md)):
- Check extraction and trends against ten or more of the owner's real reports.
- Daily data and lab data on one timeline; decide what replaces Google Fit.
- Insights that link every claim to its data, with an eval set.
- A one-page doctor-visit summary, retest reminders, and storing non-table (imaging) reports.

Known limitations are listed in [SECURITY.md](SECURITY.md).

## Credits

Bundled fonts (Plus Jakarta Sans, Instrument Serif) are under the SIL Open Font License; see [THIRD_PARTY.md](THIRD_PARTY.md).

## License

[MIT](LICENSE) © 2026 Harsha Balakrishnan
