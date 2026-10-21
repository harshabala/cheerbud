# AGENTS.md

Express + vanilla JS health dashboard (multi-user, PIN auth) with an Electron macOS wrapper. ES modules throughout.

- Install: `npm install`; run: `npm run dev` (or `dev:watch`); desktop dev: `npm run desktop:dev`; tests: `npm test`; lint: `npm run lint`.
- Server entry `src/server.js` wires a shared `ctx` into `src/routes/*` (`registerXRoutes(app, ctx)`); add routes in the matching module. Auth in `src/auth/`; JSON-file store in `src/store/` (mutators are serialized). Design docs in `docs/superpowers/`, plans in `docs/plans/`.
- Never commit `.env`, runtime state (`app-state.json` at repo root, `storage/`, `*.lock`, logs), uploads, `.DS_Store`, or build output (`dist/` was purged from history; do not re-add it or any file over 50MB).
- Keep `legacy/*` branches. Default branch is `master`; use a branch and PR.
