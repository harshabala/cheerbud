# EGM Drift Report — CheerBud (2026-11-30)

## DESIGN.md

- Missing design document: no `DESIGN.md` exists in the repository, while `public/styles.css` implements the `"Verdant Journal"` design system and `design/tokens.json` / `design/motion.json` / `design/cheerbud.fig` define 30 design tokens, 6 motion tokens, and 5 `@keyframes`.
- Undefined CSS token in markup: `public/index.html:106` (`#profileSwitcher`) references `var(--bg-card)`, which is not defined in `:root` (`public/styles.css:15-46`) or `design/tokens.json`.

## README.md

- Stale UI theme description: `README.md:7` states `- Gold + black themed UI`, whereas `public/styles.css:9-46` and `design/tokens.json` implement the `"Verdant Journal"` theme (`--bg: #F5F1EA`, `--bg-elev: #FFFFFF`, `--primary: #2D5A47`, `--accent: #C67B4E`, `--text: #1F1A14`, `"Instrument Serif"` + `"Plus Jakarta Sans"`).

## design/README.md

- Incomplete directory coverage: `design/CHANGES.md` (A4 design review proposals) and `design/screenshots/motion-before.png` (A3 baseline screenshot) exist in `design/` but are not listed in `design/README.md`.
- Token, motion, and reduced-motion descriptions (`30` tokens in `design/tokens.json`, `6` motion tokens + `5` `@keyframes` in `design/motion.json`, `prefers-reduced-motion` at `public/styles.css:1507`) match live code.

## design/CHANGES.md

- No drift detected (explicitly scoped as A4 proposals-only; `Old value` and `Source` citations match `design/tokens.json`, `design/motion.json`, `public/styles.css`, and `public/index.html`, and proposed `New value` changes are intentionally unapplied to product code).

## docs/superpowers/specs/2026-03-30-multi-user-design.md

- Storage architecture divergence (Sections 5 & 6): spec describes a single `storage/app-state.json` (v2 JSON schema) with `app-state.lock` and JSON backups; live code (`src/store/identityStore.js`, `src/store/measureStore.js`, `src/store/sqlite.js`, `src/store/dataStore.js`) uses split SQLite databases (`identity.db` and `records.db` via `node:sqlite`), retaining `app-state.json` only for legacy migration (`src/store/migrateLegacyStorage.js`, `src/store/migrateJsonToDb.js`) and sync serialization (`src/services/syncService.js`).
- Missing endpoint from spec (Section 8): `GET /api/users/:id` is specified in Section 8 but does not exist in `src/routes/users.js`.
- Undocumented implemented endpoints (Section 8): live routes in `src/routes/` include `GET /api/setup/status`, `POST /api/setup/owner`, `GET /api/auth/users` (`setup.js`); `GET/POST/DELETE /api/profiles` (`profiles.js`); `GET /api/changes`, `GET /api/measures`, `GET /api/measures/:id/series` (`measures.js`); `GET/POST/DELETE /api/timeline-events` (`events.js`); `POST /api/reports/bulk-import`, `GET /uploads/:userId/:storedName` (`reports.js`); `GET/PATCH /api/insights/settings`, `POST /api/insights/generate`, `GET /api/insights/latest` (`insights.js`); `GET /api/sync/status`, `PATCH /api/sync/settings`, `POST /api/sync/trigger`, `GET /api/storage/status` (`sync.js`).
- UI label divergence (Section 13, Milestone 4): spec specifies `"Manage Users" panel (admin only)`, whereas `public/index.html:126,135` uses `"Account PINs"`.
