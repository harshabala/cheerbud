# Changelog

Format follows Keep a Changelog; versions follow semver.

## [1.2.0] - 2026-10-13

### Security
- Report files are served only to their owner via `GET /api/reports/:id/file`; the public `/uploads` route is gone.
- Upload extensions come from the validated MIME type; the `x-user-id` header is no longer trusted for paths.
- Content-Security-Policy and related headers; API responses are `no-store`.
- Input validation for names, PINs, notes, providers, secrets, bridge URLs, and imported state; import rejects path traversal and bad hashes and revokes all sessions.
- Escalating account lockout (30 s doubling to 15 min); login limiter is pruned and keyed by IP; default limiter no longer keyed by a client header.
- State, backups, logs and uploads are created with owner-only permissions; the stored AI API key is never returned to the browser.
- Corrupt images can no longer crash the server through the OCR worker.
- Server binds to `127.0.0.1` by default (`CHEERBUD_HOST` to change).
- Production dependency advisories fixed (`npm audit --omit=dev` is clean).

### Reliability and operations
- All store mutations are serialized (no lost updates); invalid state is refused.
- Async route errors reach a central handler (generic 500, 4xx mapped) instead of crashing or returning 400 for everything.
- Graceful shutdown on SIGINT/SIGTERM; unhandled rejections logged.
- Structured JSON logging with redaction; audit log path follows `CHEERBUD_STORAGE_DIR`, keeps 3 rotations.
- `/api/health` reports version, uptime and storage/state checks (503 when degraded).
- New `npm run backup`, `restore`, `preflight`.

### Added
- Dockerfile, `.dockerignore`, complete `.env.example`, CI workflow, ARCHITECTURE/SECURITY/PRIVACY/CONTRIBUTING docs, deployment runbook.
- Accessibility: dialog semantics and focus management, keyboard PIN entry, labelled controls, live regions, skip link, visible focus, AA-contrast muted text.
- Self-hosted fonts (no Google Fonts requests).
- Electron: navigation, window-open, webview and permission lockdown; single-instance lock.
- Lint (ESLint), `test`/`check` scripts, `engines`, `.nvmrc`, `.editorconfig`; 88 tests.

## [1.1.0]
- Multi-user accounts, AI insights, cloud sync, export/import (see git history).
