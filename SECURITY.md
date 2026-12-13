# Security policy

CheerBud stores personal health records. Please report security problems privately.

## Reporting a vulnerability

- Use GitHub's private reporting: **Security → Report a vulnerability** on this repository
  (`https://github.com/harshabala/cheerbud/security/advisories/new`).
- Please do not open a public issue for anything that exposes health data, PINs or API keys.
- Include the affected route or file, steps to reproduce, and what an attacker gains.
- This is a personal project maintained in spare time: expect an acknowledgement within about a
  week. There is no bug bounty.

Only the latest commit on `master` is supported.

## Threat model

- **Local-first, single household.** The server binds to `127.0.0.1` by default and the Electron
  app always does. Health data, PIN hashes and uploads stay in the storage folder on one Mac.
- **Several people, one machine.** Up to 6 users share an install, each with a 4 to 6 digit PIN
  (bcrypt plus a pepper, per-account lockout, per-IP rate limit). Users must not be able to read
  or change each other's reports, measurements, profiles or settings; family profiles belong to
  one owner.
- **Trusted operator.** Whoever runs the server and has access to its storage folder is trusted.
  The owner (first user) is an admin who can manage users and export or import everything.
- **Network exposure is opt-in.** `HOST=0.0.0.0` makes the dashboard reachable on the LAN over
  plain HTTP. It is not designed to face the internet.
- **Data leaves the machine only when switched on:** AI insights (OpenAI or Gemini, with the
  user's own key), Google Fit / Apple Health bridge sync, and iCloud backup.

## Security audit status

A source audit on 2026-11-22 reported these CheerBud findings:

| ID | Finding | Status |
|---|---|---|
| SEC-CB-01 (critical) | Health metrics, reports and dashboard readable or writable for another user's profile via `profileId` / `x-profile-id` | **Fixed.** Every profile-scoped route goes through `resolveTargetId` (`src/auth/profileAuth.js`), which rejects profiles the caller does not own with 403. Covered by `tests/securityProfileAuthorization.test.js`. |
| SEC-CB-02 (high) | Upload route could write files before authentication, into a folder chosen by an `x-user-id` header | **Fixed.** `requireSession` runs on `POST /api/reports/upload` before multer, the upload folder comes only from the session user, and an unauthenticated upload gets 401 with nothing written. Covered by the same test file. |
| Dependency (high) | `multer` / `body-parser` denial-of-service advisories | **Fixed** by a lockfile update; `npm audit --omit=dev` reports 0 vulnerabilities. |
| Unauthenticated profile queries | `GET /api/auth/users` (the login picker) returned full user records, including the user's saved AI API key and last AI insight | **Fixed.** It now returns only `id`, `name` and `isAdmin`, and user objects no longer carry AI settings. Regression test in the same file. |

The audit counted two further medium and two low findings without describing them; the
limitations below are the ones known in the code today.

## Known limitations (not fixed)

- **Default PIN pepper.** If `CHEERBUD_PEPPER` is unset, a constant from the source code is used.
  Set a long random value before creating users (changing it later invalidates existing PINs).
- **No TLS.** With `HOST=0.0.0.0`, PINs, session ids and health data cross the LAN unencrypted.
- **User names are public on the login screen.** `GET /api/auth/users` lists user ids and names
  without a session, by design, so the login picker works.
- **Bulk import reads server folders.** `POST /api/reports/bulk-import` imports PDFs from any
  folder path the server process can read, for any signed-in user (not only the admin).
- **Outbound requests to user-supplied URLs.** The Apple Health bridge sync fetches the
  `bridgeUrl` a signed-in user provides, so on a LAN install it can be pointed at internal hosts.
- **Data at rest is not encrypted.** `identity.db`, `records.db`, uploads and stored integration
  tokens / AI keys are plain files in the storage folder; protect them with disk encryption.
- **Sessions are in memory** (30-minute idle timeout, 8-hour maximum) and are sent as an
  `x-session-id` header; they all end when the server restarts.
- **OCR language data is downloaded on first use** (tesseract.js CDN for images, GitHub for
  LiteParse scanned-PDF OCR). The report itself is not sent.
- **Dev-only advisories.** `npm audit` still lists `tar` advisories through `electron-builder`
  (build tooling, not shipped in the server).
- **Desktop build is unsigned** and not notarised.
