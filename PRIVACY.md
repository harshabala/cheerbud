# Privacy

CheerBud is local-first. The server you run (your computer or your own host) holds all data; there is no vendor backend, analytics or telemetry.

## Data stored

- Profile: display name, PIN hash, admin flag, failed-login counters.
- Health data: uploaded report files (PDF/images), extracted metrics and text previews, your notes, Google Fit / Apple Health summaries.
- Settings: AI provider choice and any API keys or tokens you enter.
- Audit log: event type, user ids and timestamps (no PINs, no health content).

Location: the storage directory (see README). Files are owner-readable only. Logs never contain PINs, tokens, API keys, session ids or note text.

## Data leaving your machine (only when you enable it)

| Feature | Destination | What is sent |
|---------|-------------|--------------|
| AI insights | OpenAI or Gemini API | A prompt built from your reports and metrics, with your API key |
| Google Fit sync | Google Fitness API | Your access token |
| Apple Health sync | The bridge URL you configure | Your bridge key |
| iCloud sync | Your iCloud Drive folder | The full app state file |
| OCR (images) | tesseract.js CDN, first use only | Nothing about you; downloads English language data (cached under the storage directory) |

Fonts are bundled; the page makes no third-party requests.

## Your controls

Delete a report (removes the file), delete a user (removes their data and uploads), export all data (`GET /api/export`, admin), restore or remove backups (`npm run backup` / `restore`), disable AI insights and sync at any time. Backups and exports contain health data and credentials: store them encrypted.
