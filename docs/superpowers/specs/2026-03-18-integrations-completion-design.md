# CheerBud — Complete Google Fit OAuth & Apple Health Ingest

## Context

CheerBud is a single-user health dashboard (Express + vanilla JS, gold/black theme) that currently has:
- Working dashboard with metric cards, trend chart, report uploads
- Google Fit sync endpoint that requires **manual token paste** — no OAuth flow
- Apple Health sync endpoint that calls an **external bridge service** that doesn't exist

This spec covers finishing both integrations so they work end-to-end.

## 1. Google Fit — Browser-Based OAuth with Persistent Tokens

### OAuth Scopes

The OAuth consent URL must request the following scope:
- `https://www.googleapis.com/auth/fitness.activity.read` — read access to step count and calorie data

### Flow

1. Dashboard shows "Connect Google Fit" button (replaces manual token input).
2. Click → `GET /api/integrations/google-fit/auth` → server builds Google OAuth URL with a random `state` parameter (stored in memory for CSRF validation) → browser redirected to Google consent screen.
3. User approves → Google redirects to `GET /api/integrations/google-fit/callback?code=...&state=...`.
4. Server validates `state` matches the stored value, then exchanges auth code for access + refresh tokens via `POST https://oauth2.googleapis.com/token`.
5. Tokens stored in `data/google-fit-tokens.json` (gitignored).
6. Server immediately fetches 7-day fitness summary, updates `data/app-state.json`. If the fetch returns empty data (no wearable paired, new account), the integration is still marked `connected: true` with zeroed metrics — the user can sync again later when data is available.
7. User redirected back to dashboard with success indicated via query param (`?googleFitConnected=1`), frontend shows toast.

### Error Handling — OAuth Callback

- If Google returns `?error=access_denied` (or any `error` param), redirect to dashboard with `?googleFitError=access_denied`. Frontend shows error toast.
- If the token exchange POST to Google fails, redirect to dashboard with `?googleFitError=token_exchange_failed`. No tokens are saved.
- If tokens are obtained but the initial data fetch (step 6) fails, tokens are still saved (connection is valid), integration is marked `connected: true` with empty data, and user is redirected with `?googleFitConnected=1`. The dashboard will show zero metrics until a successful sync.

### Token Management

- On each sync, server checks if access token is expired (compare `expiresAt` timestamp).
- If expired, use refresh token to get a new access token. Update stored tokens.
- If refresh token is revoked/invalid, clear stored tokens, update integration state to `connected: false`, and show "Reconnect Google Fit" in dashboard.
- Tokens persist across server restarts via the JSON file.

### Token File I/O

Token read/write functions (`loadTokens()`, `saveTokens()`, `deleteTokens()`) live in `src/services/googleFitService.js` alongside the other Google Fit logic. They read/write `data/google-fit-tokens.json`. The `data/` directory is ensured to exist via `fs.mkdir({ recursive: true })` before any write, matching the pattern used in `server.js` for the uploads directory.

### Disconnect

- `POST /api/integrations/google-fit/disconnect` → deletes token file, clears integration state in `app-state.json` using the existing `updateIntegration()` function (setting `connected: false`, `lastSync: null`, `data: {}`), returns JSON `{ ok: true }`.
- Frontend calls this via fetch and refreshes the dashboard.

### Sync

- `POST /api/integrations/google-fit/sync` → modified to read tokens from stored file instead of accepting `accessToken` in request body. Auto-refreshes if needed. No request body required (any body content is ignored).
- If no tokens exist (user hasn't connected via OAuth yet), returns `400` with `{ error: "Google Fit not connected. Please connect first." }`.
- The existing `fetchGoogleFitSummary` function stays mostly the same but receives token from server-side storage.
- The `process.env.GOOGLE_FIT_ACCESS_TOKEN` fallback is **removed** — tokens come exclusively from the OAuth flow.

### Configuration (`.env`)

```
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3000/api/integrations/google-fit/callback
```

The old `GOOGLE_FIT_ACCESS_TOKEN` env var is **removed** from `.env.example`.

### Frontend Changes

- Google Fit section: remove access token input form and its submit event handler.
- Show "Connect Google Fit" button when not connected.
- Show "Connected" status + "Sync Now" button + "Disconnect" button when connected.
- Disconnect button calls `POST /api/integrations/google-fit/disconnect` via fetch.
- On page load, detect `?googleFitConnected=1` or `?googleFitError=...` query params and show appropriate toast. Clean query params from URL after reading.

### Files Changed

| File | Change |
|------|--------|
| `src/server.js` | Add `/auth`, `/callback` routes; change `/disconnect` to POST; modify `/sync` to use stored tokens; remove `GOOGLE_FIT_ACCESS_TOKEN` fallback |
| `src/services/googleFitService.js` | Add `buildAuthUrl()`, `exchangeAuthCode()`, `refreshAccessToken()`, `loadTokens()`, `saveTokens()`, `deleteTokens()` functions |
| `src/store/dataStore.js` | No changes needed — existing `updateIntegration()` handles disconnect state clearing |
| `data/google-fit-tokens.json` | New — stores `{ accessToken, refreshToken, expiresAt }` (created at runtime) |
| `public/index.html` | Replace token form with connect/disconnect UI |
| `public/app.js` | Remove `googleFitForm` submit handler; add connect/disconnect/sync button logic; add query param toast detection |
| `.env.example` | Remove `GOOGLE_FIT_ACCESS_TOKEN`; add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` |
| `.gitignore` | Add `data/google-fit-tokens.json` |
| `README.md` | Update Google Fit section: replace manual token instructions with OAuth setup (create Google Cloud project, configure OAuth consent screen, set redirect URI) |

## 2. Apple Health — iOS Shortcut Ingest Endpoint

### Flow

1. Dashboard shows Apple Health status (last sync time or "Not connected") and a link to setup instructions.
2. User creates an iOS Shortcut on their iPhone (one-time setup) following instructions in README.
3. Shortcut reads HealthKit data (steps, calories, sleep) for the last 7 days, builds JSON, POSTs to CheerBud.
4. `POST /api/integrations/apple-health/ingest` validates the payload, normalizes data, stores in `app-state.json`.
5. Dashboard shows Apple Health as connected with fresh data.

### Ingest Endpoint

`POST /api/integrations/apple-health/ingest`

**Optional auth:** If `APPLE_HEALTH_INGEST_KEY` is set in `.env`, the request must include a matching `x-api-key` header. If not set, no auth required (suitable for local network use).

**Request body:**

```json
{
  "steps7d": 52000,
  "calories7d": 3400,
  "sleepAvgHours": 7.2,
  "trend": [
    { "date": "2026-03-12", "steps": 8100, "calories": 510 }
  ]
}
```

**Validation:**
- `steps7d`, `calories7d`: required, must be numbers >= 0
- `sleepAvgHours`: required, must be number >= 0
- `trend`: required, must be array. Each item must have:
  - `date`: string matching `YYYY-MM-DD` format
  - `steps`: number >= 0
  - `calories`: number >= 0

**Normalization:** `validateAndNormalizeIngest()` returns the data in the shape that `buildDashboard()` expects:

```json
{
  "provider": "appleHealth",
  "syncedAt": "2026-03-18T10:00:00.000Z",
  "totals": {
    "steps7d": 52000,
    "calories7d": 3400,
    "sleepAvgHours": 7.2
  },
  "trend": [
    { "date": "2026-03-12", "steps": 8100, "calories": 510 }
  ]
}
```

This matches the existing `state.integrations.appleHealth.data.totals.*` structure used by `buildDashboard()` in `server.js`.

**Response:** `201` with `{ integration: { connected, lastSync, data } }` on success. `400` with `{ error }` on validation failure. `401` with `{ error: "Invalid API key" }` if key mismatch.

### What Gets Removed

- `POST /api/integrations/apple-health/sync` — the bridge-client endpoint (replaced by `/ingest`)
- `fetchAppleHealthSummary()` in `appleHealthService.js` — the bridge fetch function (no longer needed)
- Bridge URL and API key form in the frontend
- `appleHealthForm` submit event handler in `app.js`
- `APPLE_HEALTH_BRIDGE_URL` and `APPLE_HEALTH_BRIDGE_KEY` from `.env.example`

### Frontend Changes

- Apple Health section: remove bridge URL / API key form and its submit handler.
- Show connection status: "Connected — last synced [time]" or "Not connected".
- Show a "Setup Guide" link/button that reveals the iOS Shortcut instructions inline or links to the README section.
- No submit form needed — data is pushed from the iOS Shortcut, not triggered from the dashboard.

### iOS Shortcut Template (documented in README)

Step-by-step instructions for creating the Shortcut:

1. Open Shortcuts app on iPhone
2. Create new Shortcut
3. Add "Find Health Samples" actions for Steps, Active Energy, Sleep Analysis (last 7 days)
4. Add "Get Dictionary" to build the JSON payload
5. Add "Get Contents of URL" to POST to `http://<mac-ip>:<port>/api/integrations/apple-health/ingest`
6. Optional: set `x-api-key` header if `APPLE_HEALTH_INGEST_KEY` is configured
7. Can be automated via Shortcuts Automations (e.g., daily at 8 AM)

### Files Changed

| File | Change |
|------|--------|
| `src/server.js` | Add `/ingest` route with validation + optional API key check; remove `/sync` route |
| `src/services/appleHealthService.js` | Replace `fetchAppleHealthSummary` with `validateAndNormalizeIngest()` that returns `{ provider, syncedAt, totals, trend }` |
| `src/store/dataStore.js` | No changes needed |
| `public/index.html` | Replace bridge form with status display + setup guide |
| `public/app.js` | Remove `appleHealthForm` submit handler; update Apple Health section rendering to show status + guide |
| `.env.example` | Replace `APPLE_HEALTH_BRIDGE_URL`/`APPLE_HEALTH_BRIDGE_KEY` with `APPLE_HEALTH_INGEST_KEY` |
| `README.md` | Add iOS Shortcut setup instructions; remove bridge service documentation |

## 3. Summary of All Endpoint Changes

| Method | Endpoint | Status |
|--------|----------|--------|
| GET | `/api/health` | Unchanged |
| GET | `/api/dashboard` | Unchanged |
| GET | `/api/reports` | Unchanged |
| POST | `/api/reports/upload` | Unchanged |
| GET | `/api/integrations/google-fit/auth` | **New** — starts OAuth flow |
| GET | `/api/integrations/google-fit/callback` | **New** — handles OAuth callback |
| POST | `/api/integrations/google-fit/sync` | **Modified** — uses stored tokens |
| POST | `/api/integrations/google-fit/disconnect` | **New** — clears tokens and state |
| POST | `/api/integrations/apple-health/ingest` | **New** — receives data from Shortcut |
| ~~POST~~ | ~~`/api/integrations/apple-health/sync`~~ | **Removed** |

## 4. Storage

- `data/app-state.json` — unchanged structure, integration data updated by new flows. This file is intentionally tracked in git (contains no secrets, provides default state for fresh clones).
- `data/google-fit-tokens.json` — new, **gitignored**, contains `{ accessToken, refreshToken, expiresAt }`. Created at runtime after first OAuth flow. Directory existence ensured via `fs.mkdir({ recursive: true })`.

## 5. Dependencies

No new npm dependencies. Google OAuth token exchange and refresh use raw `fetch` against `https://oauth2.googleapis.com/token`. The OAuth flow only needs URL construction and one POST — no SDK required.

## 6. Out of Scope

- Multi-user support / app authentication
- Auto-sync scheduling on the server side
- Apple Health direct API (not possible from web/macOS)
- Google Fit OAuth token encryption at rest (single-user local app)
- OAuth `state` parameter uses a simple in-memory random string for CSRF prevention; no persistent session store needed for single-user use
