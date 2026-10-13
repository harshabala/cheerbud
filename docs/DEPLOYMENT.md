# Deployment and runbook

## Requirements

Node 20.11+ (22 recommended) or Docker. One writable directory for state (`CHEERBUD_STORAGE_DIR`). Run exactly one instance per storage directory.

## Configure

```bash
cp .env.example .env
# set CHEERBUD_PEPPER to a unique 32+ character secret and keep a copy somewhere safe
npm run preflight
```

Changing `CHEERBUD_PEPPER` after users exist invalidates every PIN.

## Docker

```bash
docker build -t cheerbud .
docker run -d --name cheerbud --restart unless-stopped \
  -p 127.0.0.1:3000:3000 -v cheerbud-data:/data \
  -e CHEERBUD_PEPPER="<secret>" -e CHEERBUD_TRUST_PROXY=1 \
  -e CHEERBUD_ALLOWED_HOSTS=cheerbud.example.com cheerbud
```

The image runs as the non-root `node` user, stores everything in `/data`, and has a `HEALTHCHECK` on `/api/health`. (The image build is exercised by the CI `docker` job; it could not be built on the machine where this was authored because no Docker daemon was running.)

## Reverse proxy and TLS

Do not expose the container directly. Terminate TLS at a reverse proxy (Caddy, nginx, Traefik) that forwards to `127.0.0.1:3000`, set `CHEERBUD_TRUST_PROXY=1` so rate limits see the real client address, and set `CHEERBUD_ALLOWED_HOSTS`. Allow request bodies up to the import limit (25 MB) and uploads up to 15 MB.

## Desktop (macOS)

`npm run desktop:pack` or `npm run desktop:app`; data lives in `~/Library/Application Support/CheerBud Health/storage/`. Code signing and notarization are not configured (owner action).

## Backup and restore

- Automatic: each state write keeps the last 5 copies in `<storage>/backups/`, and a corrupt state file is recovered from the newest valid one on start.
- Manual full backup (state + uploads): `npm run backup [-- <dir>]` (default `<storage>/manual-backups/<timestamp>`).
- Restore (stop the server first): `npm run restore -- <backup-dir>`. It validates the backup, saves the current state to `<storage>/pre-restore-<timestamp>/`, then replaces state and uploads. Use `--force` only if a stale `app-state.json.lock` remains after a crash.
- Backups hold PIN hashes, API keys and health data: encrypt them and restrict access.

## Operations

- Health: `GET /api/health` returns 200 `{"status":"ok"}` or 503 `{"status":"degraded","checks":{...}}`.
- Logs: JSON lines on stdout/stderr (`level`, `msg`, fields; secrets redacted); `CHEERBUD_LOG_LEVEL` controls verbosity. Audit trail: `<storage>/logs/app.log` (login success/failure/lockout, PIN changes, user create/delete, export/import).
- Shutdown: SIGTERM/SIGINT drain connections (10 s cap) and stop the sync scheduler.

### Runbook

| Symptom | Check | Action |
|---------|-------|--------|
| Health 503 `storage: unwritable` | disk full / permissions / volume mount | fix permissions on the storage dir (owner-only), free space, restart |
| Health 503 `state: unreadable` | log lines at error level | restore with `npm run restore`; automatic backup recovery runs on read |
| Everyone signed out | process restarted | expected (sessions are in memory) |
| User locked out | audit log `LOGIN_BLOCKED_LOCKED`; lock lasts up to 15 min | wait, or an admin resets the PIN via Manage Users |
| Admin PIN forgotten | no other admin | stop the server, restore a backup, or edit state offline after hashing a new PIN with the same pepper |
| Server will not start (EADDRINUSE) | another instance | stop it; a second instance on the same storage dir is unsupported |
| Stale `app-state.json.lock` after a crash | no process running | delete the lock file, start again |
| Corrupt uploads / OCR errors | `ocr worker error` warnings | harmless for the server; the report keeps its metadata and a parse warning |

## Upgrading

Take a backup, pull, `npm ci --omit=dev`, `npm run preflight`, restart. See `CHANGELOG.md`.
