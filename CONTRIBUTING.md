# Contributing

1. Use Node 20.11+ (`.nvmrc` pins 22). `npm ci`.
2. Branch from `master`; open a PR. Keep commits small and focused.
3. Before pushing: `npm run check` (ESLint + Vitest) and `npm run audit:prod`.
4. Add tests with behaviour changes. Server flows live in `tests/server.test.js` and `tests/security.test.js` (helpers in `tests/helpers/server.js` start the app on a temp storage dir with a test pepper); pure logic goes under `tests/lib`, `tests/auth`, `tests/store`.
5. Follow `AGENTS.md`: no `.env`, runtime state, uploads, `dist/` or files over 50 MB in commits; keep `legacy/*` branches and `refs/old-pre-rewrite/*`; log with `src/lib/logger.js`; validate input with `src/lib/validate.js`.
6. Update `CHANGELOG.md` for user-visible changes. Security-relevant changes must also update `SECURITY.md`.
7. Frontend changes: keep controls keyboard-operable, label icon-only buttons, and check the page loads without CSP violations in the console.
