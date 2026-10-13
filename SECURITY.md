# Security

## Reporting a vulnerability

Please report privately to the repository owner (GitHub private vulnerability reporting on this repository, or direct contact). Do not open a public issue for security problems. Include steps to reproduce and the affected version.

## Controls in place

| Area | Control |
|------|---------|
| Authentication | 4-6 digit PIN, peppered bcrypt (cost 12). Opaque 256-bit session ids; 30 min idle and 8 h absolute expiry; all sessions revoked on PIN change, user deletion, and import. |
| Brute force | Per-IP login limiter (10/min), per-account lockout after 5 failures that doubles up to 15 minutes, failures and lockouts audit-logged. A 4-6 digit PIN is weak by nature: lockout is the real defence, so keep the app off the public internet. |
| Authorization | Every `/api` route except health, setup, user list and login requires a session; admin routes check `isAdmin`; report files are served only to their owner. |
| Input validation | Names, PINs, notes, provider names, API secrets, bridge URLs, ids and imported state documents are validated (`src/lib/validate.js`); JSON bodies capped at 256 kB (25 MB for import); uploads limited to 15 MB, one file, six MIME types. |
| Uploads | Extension from a MIME allow-list, random file names, per-user directory built only from the session user id, served with a fixed Content-Type and `nosniff`. |
| Web | CSP (`default-src 'self'`, no inline script, `frame-ancestors 'none'`), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy: no-referrer`, COOP/CORP, `Cache-Control: no-store` on the API, no `X-Powered-By`, optional Host allow-list. No cookies are used (so no CSRF surface); no CORS headers are sent. |
| Data at rest | State, backups, logs and uploads are created owner-only (0600/0700). The stored AI API key is write-only from the browser. Health data is not encrypted by the app: use full-disk encryption (FileVault/LUKS) and encrypt backups. |
| Dependencies | `npm run audit:prod` must be clean (it runs in CI). Dev-only advisories (Electron, electron-builder, tar) are tracked in docs/PRODUCTION_READINESS.md. |
| Electron | `contextIsolation`, `sandbox`, no node integration, `webSecurity`, no webview, window-open and cross-origin navigation denied, all permission prompts denied, single instance. |

## Known limitations

- The PEPPER defaults to a built-in value when `CHEERBUD_PEPPER` is unset (kept for backward compatibility with existing installs). Set a unique value for every new deployment; changing it later invalidates all PINs.
- Third-party credentials entered by users (Google Fit token, bridge key, AI key) are stored in the state file in plain text, protected only by file permissions.
- Exports contain PIN hashes and those credentials; treat them as secrets.
- Session ids live in `localStorage`; a successful XSS would expose them, which is why the CSP is strict.
- iCloud sync copies the full state (including the items above) into the user's iCloud Drive.
