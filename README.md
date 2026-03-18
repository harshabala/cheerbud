# CheerBud Health App

A full-stack health dashboard with:
- Gold + black themed UI
- API-driven dashboard data
- Health report uploads (PDF + screenshots)
- Google Fit sync endpoint
- Apple Health sync via bridge endpoint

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

- `GET /api/health` - health check
- `GET /api/dashboard` - dashboard summary + trend + reports + integration status
- `GET /api/reports` - list uploaded reports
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

- Uploaded files: `uploads/`
- App state JSON: `data/app-state.json`
