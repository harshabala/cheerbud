# AGENTS.md

Express + vanilla JS health dashboard (multi-user, PIN auth) with an Electron macOS wrapper. ES modules throughout.

- Install: `npm install`; run: `npm run dev` (or `dev:watch`); desktop dev: `npm run desktop:dev`; tests: `npm test`; lint: `npm run lint`; all: `npm run check`.
- Server entry `src/server.js`; auth in `src/auth/`; JSON-file store in `src/store/`. Design docs in `docs/superpowers/`.
- Never commit `.env`, runtime state (`app-state.json` at repo root, `storage/`, `*.lock`, logs), uploads, `.DS_Store`, or build output (`dist/` was purged from history; do not re-add it or any file over 50MB).
- Keep `legacy/*` branches. Default branch is `master`; use a branch and PR.
- Security invariants (tests enforce them): report files only via `GET /api/reports/:id/file` with session + ownership; upload extension comes from the MIME map, never the client name; all `/api` routes except the public list in `src/server.js` go through the session gate; the stored AI API key is never returned to the client; state/backup/log files are 0600; store mutations go through the serialized queue in `src/store/dataStore.js`.
- Use `src/lib/logger.js` instead of `console.*` (it redacts secrets and health notes). Validate request input with `src/lib/validate.js`.
- Docs: ARCHITECTURE.md, SECURITY.md, PRIVACY.md, CONTRIBUTING.md, docs/DEPLOYMENT.md, CHANGELOG.md. Update CHANGELOG.md for user-visible changes.
