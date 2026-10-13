# Production readiness

Audit date: 2026-10-12. Scores are 0-10; 10 is awarded only when the item is verifiably complete.

## Baseline (master at 7101eb1)

| # | Dimension | Score | Evidence |
|---|-----------|-------|----------|
| 1 | Build and run reproducible | 4 | Lockfile present, but no `engines`, no `.nvmrc`, no `test` script, no Dockerfile. |
| 2 | Tests | 5 | 47 Vitest tests; 3 integration tests time out at the default 5 s under load (bcrypt cost 12); no `test` script, no coverage, no lockout/validation/header tests. |
| 3 | Static quality | 1 | No linter, no formatter, no editorconfig. |
| 4 | Security and privacy | 3 | Uploads served unauthenticated at `/uploads`; upload extension taken from the client file name (stored XSS via `.html`); no security headers or CSP; hard-coded default pepper; fixed 30 s lockout that never escalates; login limiter map never pruned; default rate limiter keyed by a client-supplied header (bypassable); API keys/tokens and health data stored as world-readable plaintext; no input validation beyond presence; 11 production audit findings (1 critical: `proxy-addr`). |
| 5 | Reliability | 4 | Atomic state write and rotating backups exist, but read-modify-write is not serialized (lost updates), async route errors are unhandled in Express 4 (process-crash risk), every error maps to HTTP 400, audit log path depends on `process.cwd()`, no graceful shutdown, no restore tool. |
| 6 | Config and deploy | 3 | `.env.example` lists 4 of ~12 variables; no Dockerfile, deploy doc, CHANGELOG or version policy. |
| 7 | CI | 0 | No workflow files. |
| 8 | Docs | 4 | README and AGENTS.md only; no ARCHITECTURE, CONTRIBUTING, SECURITY, PRIVACY. |
| 9 | UX, accessibility, performance | 4 | Not audited by the original authors; PIN pad buttons have no accessible names for icon-only controls, modals lack dialog semantics, external Google Fonts request. |
| 10 | Operability | 2 | `/api/health` returns only a timestamp; logs are unstructured `console.*`; no runbook. |

## After (branch prod/10-of-10-20261012, v1.2.0)

| # | Dimension | Before | After | Evidence and what keeps it below 10 |
|---|-----------|--------|-------|-------------------------------------|
| 1 | Build and run reproducible | 4 | 8 | `npm ci` from lockfile, `engines`, `.nvmrc`, Dockerfile, `preflight`. Verified: clean `npm ci --omit=dev` copy of the image contents starts and serves `/api/health`. Not verified: `docker build` (no Docker daemon available here). |
| 2 | Tests | 5 | 8 | 88 deterministic tests (about 15 s), no timeouts; new coverage for validation, lockout, rate limiting, headers, auth gate, upload isolation, import hardening, serialized writes, permissions, backup/restore. No coverage threshold enforced; frontend JS untested. |
| 3 | Static quality | 1 | 8 | ESLint flat config clean in CI and locally, `.editorconfig`. No formatter and no type checking (plain JS). |
| 4 | Security and privacy | 3 | 8 | See SECURITY.md. `npm audit --omit=dev` is clean. Remaining: 21 dev-only advisories (Electron 33, electron-builder, tar), weak 4-6 digit PIN by design, third-party tokens stored as plaintext in the state file, built-in default pepper kept for backward compatibility, no app-level encryption at rest. |
| 5 | Reliability | 4 | 8 | Serialized mutations, state validation before write, central error handling, graceful shutdown, backup rotation plus `backup`/`restore` scripts, OCR crash fixed. Sessions are in memory; single-process design. |
| 6 | Config and deploy | 3 | 8 | Complete `.env.example`, Dockerfile, `.dockerignore`, DEPLOYMENT.md, CHANGELOG, semver 1.2.0, lockfile. No signing/notarization, no release automation. |
| 7 | CI | 0 | 7 | `.github/workflows/ci.yml` (lint, tests on Node 20/22, prod audit, Docker build and health smoke test). Cannot run: GitHub Actions is failing account-wide (billing), so only the equivalent commands were run locally and YAML syntax was checked. |
| 8 | Docs | 4 | 9 | README refreshed, AGENTS, ARCHITECTURE, CONTRIBUTING, SECURITY, PRIVACY, DEPLOYMENT/runbook, CHANGELOG. |
| 9 | UX, accessibility, performance | 4 | 7 | Dialog semantics and focus management, keyboard PIN entry, labelled controls, live regions, skip link, focus ring, AA contrast for muted text, self-hosted fonts. Checked by DOM inspection and a manual run in a browser only; no automated axe/Lighthouse run, no screen-reader testing, no performance budget. |
| 10 | Operability | 2 | 8 | Health endpoint with checks (503 when degraded), structured redacted logs, audit log, runbook, graceful shutdown, crash logging. No metrics endpoint or external alerting. |

### Verification performed

`npm run lint` (clean), `npm test` (12 files, 88 tests, run repeatedly), `npm run audit:prod` (0 vulnerabilities), a production-style install of the image contents plus a live start/health/shutdown check, and a manual browser run (onboarding, dashboard, modal focus handling, upload, report fetch) with no console or CSP errors.

### Not verified here

- `docker build` / container run (no Docker daemon was running).
- Electron changes (`electron/main.cjs`): syntax-checked and linted only; the window was not launched. Packaging (`electron-builder`) was not run.
- GitHub Actions execution (billing failure).

### Blocked on owner

- Decide whether to upgrade Electron (33.x to a supported major) and electron-builder; this clears the remaining dev-only `npm audit` findings but is a breaking toolchain change that needs a desktop run.
- Set a unique `CHEERBUD_PEPPER` for any deployment (existing installs must keep the legacy default or reset PINs).
- macOS code signing and notarization credentials; release/tagging and distribution.
- Choose a license (none exists; deliberately not added).
- Fix GitHub Actions billing so CI can run, then confirm the `docker` job passes.
- Hosting, TLS and domain if it will be exposed beyond localhost; decide on encrypting backups and the state file at rest.
- Confirm the privacy choices in PRIVACY.md (AI provider, iCloud sync) match intent.
