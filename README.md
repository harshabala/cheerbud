# CheerBud Health App

A full-stack health dashboard with:
- Gold + black themed UI
- API-driven dashboard data
- Health report uploads (PDF + screenshots)
- Google Fit OAuth integration
- Apple Health sync via iOS Shortcut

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

## API endpoints

- `GET /api/health` — health check
- `GET /api/dashboard` — dashboard summary + trend + reports + integration status
- `GET /api/reports` — list uploaded reports
- `POST /api/reports/upload` — upload health report (`multipart/form-data` with `report` field)
- `GET /api/integrations/google-fit/auth` — start Google Fit OAuth flow
- `GET /api/integrations/google-fit/callback` — OAuth callback (handled automatically)
- `POST /api/integrations/google-fit/sync` — sync Google Fit data (uses stored tokens)
- `POST /api/integrations/google-fit/disconnect` — disconnect Google Fit
- `POST /api/integrations/apple-health/ingest` — receive Apple Health data from iOS Shortcut

## Google Fit setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project (or use an existing one)
3. Enable the **Fitness API**
4. Go to **APIs & Services > Credentials**
5. Create an **OAuth 2.0 Client ID** (Web application type)
6. Add `http://localhost:3000/api/integrations/google-fit/callback` as an authorized redirect URI
7. Copy the Client ID and Client Secret into your `.env` file:

```
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REDIRECT_URI=http://localhost:3000/api/integrations/google-fit/callback
```

8. Start the app and click **Connect Google Fit** on the dashboard
9. Approve access in the Google consent screen
10. Data syncs automatically after connecting. Use **Sync Now** to refresh.

## Apple Health setup (iOS Shortcut)

Since Apple HealthKit is only available on iOS devices, data is pushed from your iPhone to CheerBud via an iOS Shortcut.

### Create the Shortcut

1. Open the **Shortcuts** app on your iPhone
2. Tap **+** to create a new Shortcut
3. Add **Find Health Samples** for:
   - **Steps** (last 7 days) — sum the results
   - **Active Energy** (last 7 days) — sum the results
   - **Sleep Analysis** (last 7 days) — calculate average hours
4. For daily trend data, add **Find Health Samples** for Steps and Active Energy grouped by day
5. Use **Get Dictionary** to build a JSON object:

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

6. Add **Get Contents of URL**:
   - URL: `http://<your-mac-ip>:3000/api/integrations/apple-health/ingest`
   - Method: POST
   - Headers: `Content-Type: application/json`
   - Body: the dictionary from step 5

7. Optional: if you set `APPLE_HEALTH_INGEST_KEY` in `.env`, add an `x-api-key` header with the same value

### Automate it

Go to **Automations** in the Shortcuts app and set the Shortcut to run daily (e.g., 8 AM). Your health data will sync automatically.

### Find your Mac's IP

Run in Terminal: `ipconfig getifaddr en0`

Make sure your iPhone and Mac are on the same Wi-Fi network.

## Storage

- Uploaded files: `uploads/`
- App state JSON: `data/app-state.json`
- Google Fit tokens: `data/google-fit-tokens.json` (gitignored)
