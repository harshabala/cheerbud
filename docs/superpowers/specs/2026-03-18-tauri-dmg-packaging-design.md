# CheerBud — Tauri Native macOS App with DMG Packaging

## Context

CheerBud is a single-user health dashboard currently running as a Node.js Express app with vanilla JS frontend. The user wants it packaged as a native macOS `.dmg` app — double-click to install, double-click to run, no terminal needed.

**Approach chosen:** Tauri with full Rust backend (C2) — rewrite the Express backend as Tauri commands, use the system WebView for rendering, produce a ~10-15MB DMG.

## 1. Architecture

### Before (Express)
```
Node.js Express server → serves HTML/CSS/JS → browser renders
Frontend calls fetch("/api/...") → Express routes → JSON file storage
```

### After (Tauri)
```
Rust backend (Tauri commands) → system WebView renders HTML/CSS/JS
Frontend calls invoke("command") → Tauri #[tauri::command] → JSON file storage
```

### What stays the same
- `public/index.html` — nearly identical (minor upload form change, settings section added)
- `public/styles.css` — completely unchanged
- `public/app.js` — same rendering logic, `fetch()` calls become `invoke()` calls
- Gold/black theme, dashboard layout, all UI — identical visual result

### What gets rewritten in Rust
- `src/server.js` → removed entirely
- `src/store/dataStore.js` → `src-tauri/src/store.rs`
- `src/services/googleFitService.js` → `src-tauri/src/google_fit.rs`
- `src/services/appleHealthService.js` → `src-tauri/src/apple_health.rs`
- Express routes → `src-tauri/src/commands.rs` (Tauri commands)
- File upload via multer → Tauri file dialog + file copy

## 2. File Structure

```
src-tauri/
  src/
    main.rs            — Tauri app entry point, registers commands, initializes state and plugins
    store.rs           — AppState struct, JSON persistence, dashboard aggregation logic
    google_fit.rs      — OAuth URL building, token exchange, token refresh, token I/O, Fitness API fetch
    apple_health.rs    — Ingest payload validation and normalization
    commands.rs        — All #[tauri::command] functions
    config.rs          — Config struct, read/write ~/.cheerbud/config.json
    ingest_server.rs   — Lightweight HTTP listener for Apple Health ingest endpoint
  tauri.conf.json      — Tauri config (window, app ID, icon, permissions, capabilities)
  Cargo.toml           — Rust dependencies
  icons/               — Generated icon set from user's gold lotus image
  capabilities/
    default.json       — Tauri v2 capability permissions (dialog, etc.)
public/
  index.html           — Modified (upload form → button, settings section, Tauri asset protocol for files)
  styles.css           — Unchanged
  app.js               — Modified (fetch → invoke, upload via Tauri dialog, asset protocol for report viewing)
```

## 3. Rust Backend Modules

### store.rs — State Persistence

Manages `AppState` in a `Mutex<AppState>` via Tauri's managed state.

```rust
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct AppState {
    reports: Vec<Report>,
    integrations: Integrations,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Report {
    id: String,
    original_name: String,
    stored_name: String,
    mime_type: String,
    size: u64,
    notes: String,
    uploaded_at: String,
    path: String,  // absolute filesystem path to ~/.cheerbud/uploads/<uuid>.<ext>
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Integrations {
    google_fit: IntegrationState,
    apple_health: IntegrationState,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct IntegrationState {
    connected: bool,
    last_sync: Option<String>,
    data: serde_json::Value,
}
```

All structs use `#[serde(rename_all = "camelCase")]` to match the existing JSON format used by the Node.js app.

- On startup: load from `~/.cheerbud/app-state.json` (create with defaults if missing)
- On every mutation: persist back to disk
- Directory created via `fs::create_dir_all` on first access

**Dashboard aggregation logic** (ported from `buildDashboard()` in the existing `server.js`):

The `build_dashboard()` function in `store.rs` must replicate this exact logic:
- `steps7d` = Google Fit `data.totals.steps7d` + Apple Health `data.totals.steps7d`
- `calories7d` = Google Fit `data.totals.calories7d` + Apple Health `data.totals.calories7d`
- `sleepAvgHours` = Apple Health `data.totals.sleepAvgHours` only (Google Fit doesn't provide sleep)
- `trend` = prefer Google Fit trend if non-empty, else Apple Health trend, else empty array
- `reports` = first 8 reports (most recent first)
- `reportsUploaded` = total count of reports
- `lastReportUploadedAt` = first report's `uploadedAt` or null

### google_fit.rs — OAuth + Fitness API

**Token struct:**
```rust
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct GoogleFitTokens {
    access_token: String,
    refresh_token: String,
    expires_at: i64,  // unix millis
}
```

Uses `#[serde(rename_all = "camelCase")]` for JSON compatibility with the existing token format (`accessToken`, `refreshToken`, `expiresAt`).

**Functions:**
- `build_auth_url(client_id, redirect_uri, state) -> String` — constructs Google OAuth consent URL with scope `https://www.googleapis.com/auth/fitness.activity.read`, `access_type=offline`, `prompt=consent`
- `exchange_auth_code(code, client_id, client_secret, redirect_uri) -> GoogleFitTokens` — POST to `https://oauth2.googleapis.com/token` with `grant_type=authorization_code`
- `refresh_access_token(refresh_token, client_id, client_secret) -> GoogleFitTokens` — POST with `grant_type=refresh_token`
- `get_valid_access_token(config) -> Option<String>` — load tokens, refresh if expired (60s buffer), delete if refresh fails
- `fetch_fitness_summary(access_token, days) -> FitnessData` — POST to Google Fit aggregate endpoint for steps + calories over N days
- `load_tokens() -> Option<GoogleFitTokens>` — read from `~/.cheerbud/google-fit-tokens.json`
- `save_tokens(tokens)` — write to `~/.cheerbud/google-fit-tokens.json`
- `delete_tokens()` — remove file if exists

**OAuth flow for desktop app:**
1. `google_fit_auth` command starts a temporary `TcpListener` on `127.0.0.1:0` (random available port)
2. Builds OAuth URL with `redirect_uri=http://127.0.0.1:<port>`
3. Opens system browser via `open::that(url)`
4. Listener waits for Google's callback, extracts `code` and `state` params
5. Exchanges code for tokens, saves them, fetches initial data (if fetch fails, tokens are still saved, integration marked connected with empty data)
6. Shuts down listener
7. Returns success/error to frontend

**Error handling:**
- If Google returns `?error=...` to the callback, return error string to frontend
- If token exchange fails, return error to frontend, no tokens saved
- Listener has a 120-second timeout — if no callback received, return timeout error

**CSRF protection:** Random `state` string generated per auth attempt, validated on callback.

### apple_health.rs — Ingest Validation

**Function:**
- `validate_and_normalize(body: serde_json::Value) -> Result<NormalizedData, Vec<String>>`

**Validation rules (same as current):**
- `steps7d`: required, number >= 0
- `calories7d`: required, number >= 0
- `sleepAvgHours`: required, number >= 0
- `trend`: required, array. Each item: `date` (YYYY-MM-DD string), `steps` (number >= 0), `calories` (number >= 0)

**Normalized output shape:**
```json
{
  "provider": "appleHealth",
  "syncedAt": "2026-03-18T10:00:00.000Z",
  "totals": { "steps7d": 52000, "calories7d": 3400, "sleepAvgHours": 7.2 },
  "trend": [{ "date": "2026-03-12", "steps": 8100, "calories": 510 }]
}
```

### config.rs — App Configuration

Stores settings in `~/.cheerbud/config.json`:

```json
{
  "googleClientId": "",
  "googleClientSecret": "",
  "appleHealthIngestKey": "",
  "ingestPort": 3000
}
```

- Loaded on startup (created with defaults if missing)
- Modified via `save_config` command from the Settings panel in the UI
- No `.env` file needed

### ingest_server.rs — Apple Health HTTP Listener

A lightweight HTTP server running in the background for the iOS Shortcut to push data.

**Bind address:** `0.0.0.0:<ingestPort>` (binds to all interfaces so the iOS Shortcut can reach it from another device on the same network). Default port: 3000.

**Single endpoint:** `POST /api/integrations/apple-health/ingest`
- Validates `x-api-key` header against `config.appleHealthIngestKey` (if set)
- Validates and normalizes the JSON body via `apple_health::validate_and_normalize`
- Updates app state (needs access to the shared `Mutex<AppState>`)
- Returns 201 with integration state, 400 for validation errors, 401 for bad key

**Error handling:**
- If the configured port is already in use, log a warning and try ports +1, +2, etc. up to 20 attempts (same fallback pattern as the existing Express server)
- The actual bound port is stored so the UI can display it

**Lifecycle:**
- Starts when the app launches
- Stops when the app quits
- Runs on a background Tokio task
- Uses `tiny_http` (lightweight, single-purpose)
- If `save_config` changes the port, the server is stopped and restarted on the new port

### commands.rs — Tauri Commands

Thin layer that calls into the modules above:

| Command | Maps to | Returns |
|---------|---------|---------|
| `get_dashboard` | `store::build_dashboard()` (aggregation logic specified above) | `{ summary, trend, integrations, reports }` |
| `get_reports` | `store::get_state().reports` | `{ reports: [...] }` |
| `upload_report(path, notes)` | Validate size (<= 15MB), copy to `~/.cheerbud/uploads/`, add to state | `{ report }` |
| `open_report(stored_name)` | Opens the file with the system default app via `open::that()` | `{ ok: true }` |
| `google_fit_auth` | Start listener, open browser, exchange code, fetch data | `{ ok: true }` or error |
| `google_fit_sync` | `google_fit::get_valid_access_token` → `fetch_fitness_summary` | `{ integration }` |
| `google_fit_disconnect` | Delete tokens, clear state | `{ ok: true }` |
| `apple_health_ingest(data)` | `apple_health::validate_and_normalize` → update state | `{ integration }` |
| `get_config` | Read config (masks secrets for display) | `{ config }` |
| `save_config(config)` | Write config, restart ingest server if port changed | `{ ok: true }` |

**`upload_report` details:**
- Validates file extension against allowed list: `pdf`, `png`, `jpg`, `jpeg`, `webp`, `heic`, `heif`
- Validates file size <= 15MB (matching existing Express limit)
- Copies file to `~/.cheerbud/uploads/<uuid>.<ext>`
- Stores absolute path in the report record
- Returns the report object with all metadata

**`open_report` details:**
- Takes `stored_name` (the UUID filename)
- Resolves to `~/.cheerbud/uploads/<stored_name>`
- Opens with system default app (`open::that()`) — Preview for images, default PDF viewer for PDFs
- This replaces the old `<a href="/uploads/...">View</a>` pattern since there's no HTTP server to serve files

## 4. Frontend Changes

### public/app.js

**Pattern change:** All `fetch()` → `invoke()`:

```js
// Before
const data = await requestJson("/api/dashboard");

// After
const { invoke } = window.__TAURI__.core;
const data = await invoke("get_dashboard");
```

The old `requestJson` helper is removed entirely. All API calls use `invoke()`.

**Upload change:** Instead of FormData + fetch, use Tauri dialog:

```js
const { open } = window.__TAURI__.dialog;
const filePath = await open({
  filters: [{ name: "Reports", extensions: ["pdf", "png", "jpg", "jpeg", "webp", "heic", "heif"] }]
});
if (filePath) {
  const notes = document.getElementById("uploadNotes").value;
  await invoke("upload_report", { path: filePath, notes });
}
```

**Report viewing:** Instead of `<a href="${report.path}">View</a>`, reports have a "View" button that calls:

```js
await invoke("open_report", { storedName: report.storedName });
```

This opens the file in the system default app (Preview, PDF viewer, etc.).

**Google Fit auth:** `invoke("google_fit_auth")` instead of navigating to `/api/...`. The command handles everything (opens browser, waits for callback, returns success/error). Frontend shows a loading state while waiting.

**OAuth redirect detection:** Removed (no longer needed — no browser redirects).

**New: Settings panel rendering** — `renderSettings(config)` function populates the settings section with current values and a save button.

### public/index.html

- Replace upload `<form enctype="multipart/form-data">` with a button + notes textarea (no file input needed, Tauri dialog handles file selection)
- Add a Settings section at the bottom with inputs for: Google Client ID, Google Client Secret, Apple Health Ingest Key, Ingest Port
- Keep `<script src="/app.js" defer>` — Tauri serves static files from the `public/` directory the same way

### public/styles.css

No changes.

## 5. App Icon

The user provided a gold lotus + heartbeat image on black background. This will be:
1. Saved as `src-tauri/icons/icon.png` (1024x1024)
2. Converted via `cargo tauri icon` to all required sizes and formats (`.icns` for macOS)
3. Referenced in `tauri.conf.json`

## 6. Tauri Configuration

### tauri.conf.json

Key settings:
- `productName`: "CheerBud"
- `identifier`: "com.cheerbud.health"
- `build.frontendDist`: "../public"
- `app.windows`: single window, 1200x800, title "CheerBud Health Dashboard", centered, resizable, minWidth 600, minHeight 500
- `app.security.csp`: `"default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' asset: https:"` — allows Google Fonts loading and Tauri asset protocol
- `bundle.macOS.dmg`: enabled
- `bundle.icon`: points to generated icons
- `plugins`: register `dialog` plugin

### capabilities/default.json (Tauri v2 permissions)

```json
{
  "identifier": "default",
  "windows": ["main"],
  "permissions": [
    "core:default",
    "dialog:default",
    "dialog:allow-open"
  ]
}
```

### main.rs — Plugin Initialization

```rust
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Mutex::new(load_or_create_state()))
        .invoke_handler(tauri::generate_handler![
            get_dashboard,
            get_reports,
            upload_report,
            open_report,
            google_fit_auth,
            google_fit_sync,
            google_fit_disconnect,
            apple_health_ingest,
            get_config,
            save_config,
        ])
        .setup(|app| {
            // Start ingest server on background thread
            start_ingest_server(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error running CheerBud");
}
```

## 7. Rust Dependencies (Cargo.toml)

```toml
[dependencies]
tauri = { version = "2", features = [] }
tauri-plugin-dialog = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
reqwest = { version = "0.12", features = ["json"] }
uuid = { version = "1", features = ["v4"] }
chrono = "0.4"
tokio = { version = "1", features = ["full"] }
open = "5"
tiny_http = "0.12"
rand = "0.8"
```

## 8. Build & Distribution

**Prerequisites:**
- Rust toolchain (`rustup`)
- Xcode Command Line Tools (for macOS compilation)
- Tauri CLI (`cargo install tauri-cli`)

**Build command:**
```bash
cargo tauri build
```

**Output:**
- `src-tauri/target/release/bundle/dmg/CheerBud_<version>_aarch64.dmg` (Apple Silicon)
- DMG contains `CheerBud.app` + Applications shortcut
- Estimated size: ~10-15MB

**Note:** The app is unsigned (no Apple Developer certificate). On first launch, the user needs to right-click → Open → confirm to bypass Gatekeeper. This is standard for locally-built macOS apps.

## 9. Data Location

All app data lives in `~/.cheerbud/`:
- `app-state.json` — reports and integration state
- `config.json` — OAuth credentials, ingest settings
- `google-fit-tokens.json` — OAuth tokens
- `uploads/` — uploaded report files

This directory is created on first launch if it doesn't exist.

## 10. Data Migration

On first launch, if `~/.cheerbud/app-state.json` does not exist but the old `data/app-state.json` exists relative to the binary (or in the known previous project location), the app performs a one-time migration:
1. Copy `data/app-state.json` → `~/.cheerbud/app-state.json`
2. Copy `uploads/*` → `~/.cheerbud/uploads/`
3. Update report `path` fields in the copied state to point to the new `~/.cheerbud/uploads/` location
4. Copy `data/google-fit-tokens.json` → `~/.cheerbud/google-fit-tokens.json` (if exists)
5. Log migration result

If the old files don't exist, this step is silently skipped (fresh install). Migration is best-effort — if any step fails, continue with remaining steps and start with defaults for the failed items.

## 11. What Gets Removed

The following Node.js files are no longer needed for the Tauri app:
- `src/server.js`
- `src/store/dataStore.js`
- `src/services/googleFitService.js`
- `src/services/appleHealthService.js`
- `package.json`, `package-lock.json`, `nodemon.json`
- `node_modules/`
- `.env`, `.env.example`
- `uploads/.gitkeep`
- `data/app-state.json`

**These files will be kept in git history** but removed from the working tree. The project transitions from a Node.js app to a Tauri app.

## 12. Out of Scope

- Code signing / Apple Developer notarization
- Auto-update mechanism
- Multi-platform builds (Linux, Windows)
