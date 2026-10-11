# AGENTS.md

Express + vanilla JS health dashboard (multi-user, PIN auth) with an Electron macOS wrapper. ES modules throughout.

- Install: `npm install`; run: `npm run dev` (or `dev:watch`); desktop dev: `npm run desktop:dev`; tests: `npx vitest run` (no `test` script).
- Server entry `src/server.js`; auth in `src/auth/`; JSON-file store in `src/store/`. Design docs in `docs/superpowers/`.
- Never commit `.env`, runtime state (`app-state.json` at repo root, `storage/`, `*.lock`, logs), uploads, `.DS_Store`, or build output (`dist/` was purged from history; do not re-add it or any file over 50MB).
- Keep `legacy/*` branches. Default branch is `master`; use a branch and PR.
