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

## After

_Filled in at the end of the work (see below)._
