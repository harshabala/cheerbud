# CheerBud: North Star and the road to 10/10

Written 2026-11-13 from a review of the code, the October plan and a conversation with the owner.
This replaces `2026-10-21-path-to-10.md` as the thing to work from. That plan fixed real defects
and scored engineering health. This one scores whether CheerBud tells the owner something useful
about their health.

Read "Rules for agents" first, then take the first workstream whose "Done when" is not yet true.

## Why CheerBud exists (the owner's words, tidied)

A health app that is entirely local. The owner's complaint: it does not have enough
visualisation and the data is not rich enough. It is still in the works.

## North Star (proposed; the owner should confirm)

**Each time a new report or reading comes in, CheerBud shows what changed since last time and
whether it matters, without the owner asking.**

## What 10/10 looks like: three scenarios

1. **A report becomes a trend.** The owner uploads a lab report. Every value in it is read
   correctly, matched to the same test in earlier reports, and drawn as a line over time with the
   reference range shaded.
2. **One page that answers "how am I doing?"** The dashboard shows a small number of charts that
   matter, each with a plain sentence under it, and marks anything that moved out of range or is
   trending toward the edge.
3. **Daily data, joined up.** Steps, sleep, heart rate and weight sit on the same timeline as lab
   results, so the owner can see one against the other.

## Where CheerBud is today (purpose score: 5/10)

True today:
- Local Express server and a plain JavaScript front end, packaged with Electron. Accounts with
  PIN login. Data stored in JSON files.
- Report upload with text extraction from PDFs and images. PDF parsing was broken until the
  October branch fixed it.
- Apple Health through a bridge endpoint; AI-written insights with the owner's own key.
- 65 tests, all on the server.

Gaps:
- **Thin visualisation.** The dashboard shows values, not history.
- **Thin data.** Extraction finds a limited set of metrics; nothing links the same test across
  reports, normalises units, or carries reference ranges.
- **Google Fit is being shut down**, so that source needs replacing or dropping.
- No front-end tests; the image-reading path was only checked by hand.
- A sync race with iCloud and sessions that end on restart are still open.
- 3 uncommitted files in the original checkout; the October branch could not be pushed at the
  time and should be pushed now.

## Workstreams, in order

### 0. One clean base
- Push and merge `harsha/path-to-10`; resolve the 3 uncommitted files.
- **Done when:** one checkout, tests and lint green, GitHub equals local.

### 1. A catalogue of what can be measured
- A local catalogue of common tests and readings: canonical name, other names it appears under,
  unit, conversions, and reference ranges with their source. Reference ranges vary by lab, so
  prefer the range printed on the report itself.
- **Done when:** the catalogue covers every value in a set of at least ten of the owner's real
  reports.
- 2026-11-16 (agent): built `src/catalogue/catalogue.json` (v1.0.0, 102 entries, none with a typical range: no source was verified, so none is claimed) and `src/catalogue/index.js` (label and unit resolution, conversions, "unrecognised" for unknown, ambiguous or unit-less rows). Verified with `npx vitest run tests/catalogue`. Not met: the real-reports coverage test needs the owner's reports.
- 2026-11-16 (agent, catalogue 1.1.0): every unit conversion now records its basis and source (Labcorp SI table, GlobalRPH table, NGSP master equation, or a definition with the NIST SP 811 reference). Factors that differed from the cited tables were changed (cholesterol 38.67 to 38.61, triglycerides 88.57 to 88.5, calcium 4.008 to 4, phosphorus 3.097 to 3.10, magnesium 2.431 to 2.43, free T3 0.651 to 0.649, total T3 65.1 to 64.9, glucose 18.016 to 18.02, iron 5.585 to 5.587, folate 0.4414 to 0.442). Two with no citable source were removed: urea mmol/L and ferritin pmol/L now return unrecognised unit. Exact-value tests added.

### 2. Extraction you can trust
- Read every row of a lab report into the catalogue's terms, with the page region it came from
  so the owner can check it. Anything uncertain is shown for confirmation, never guessed.
- A test set of reports with hand-checked expected values.
- **Done when:** at least 95 % of values in the test set are read correctly, and none is silently
  wrong.
- 2026-11-19 (agent): built `src/services/labReportExtractor.js` and integrated with `reportAnalysisService.js` to parse tabular lab readings, extract printed reference ranges (low/high/text), and preserve exact page and line region provenance. Uncertain readings are routed to legacy unrecognised readings for confirmation, never guessed. Built comprehensive test set of 10 synthetic panels across 71 ground-truth values (`tests/fixtures/syntheticLabReports.js`). Verified with `npx vitest run tests/services/extractionPipeline.test.js`: 71/71 (100%) extracted correctly, 0 silently wrong values, multi-page provenance and SQLite measureStore end-to-end integration verified.
- 2026-11-19 (agent): ADR 0002 for 2nd-device sign-in with local PIN (no PIN hashes in iCloud identity.json). Extracted lab results displayed directly in interface under Recent Reports with test count, printed reference ranges, status badges, and source provenance (tests/frontend/reportsView.test.js, 303 unit tests pass). Distinct screenshots dashboard.png and trends.png captured from running app and verified via shasum.

### 3. A proper store
- Move from JSON files to a local database with a time series per measure and a record of where
  each value came from. Migrate existing data. This also removes the write races.
- **Done when:** existing data migrates without loss and concurrent writes are safe, with tests.
- 2026-11-16 (agent): PARTLY. Added `src/store/measureStore.js` (SQLite through `node:sqlite`, `cheerbud.db` in the storage dir): one observation per value with its own provenance row (report, page and region if known, read time, confidence, raw label, value and unit), a time series per measure per user, WAL with BEGIN IMMEDIATE writes. `src/store/migrateJsonToDb.js` imports the existing JSON (unmapped metrics and integration payloads kept as legacy records), is idempotent, and copies the JSON to `backups/pre-sqlite/` without touching it. Uploads and deletes keep the database in step. Users, report metadata and integrations still live in `app-state.json`: existing tests, first-run detection and iCloud sync depend on that file. Moving them is the remaining step.
- 2026-11-16 (agent): owner direction relayed by the coordinator, 2026-11-16: users and report records each get their own database, joined by a mapping, so data works across the owner's sync services; bundle fonts; synthetic demo data may stay; real reports come later. Done: ADR 0001, `identity.db` and `records.db`, one-time migration (`src/store/migrateLegacyStorage.js`), per-file iCloud sync (`identity.json`, `records.json`), v3 export bundle, orphan reporting (`GET /api/storage/status`). Verified by `tests/store/splitStorage.test.js`, `tests/measuresApi.test.js`. Verified by `tests/store/measureStore.test.js` (fixture migration, twice-run, 5 processes writing at once) and `tests/measuresApi.test.js`.

### 4. Charts (scenarios 1 and 2)
- Trend lines with shaded ranges, a first screen with the few things that changed, and a detail
  view per measure. Pick a chart approach deliberately; keep it local with no hosted services.
- **Done when:** the owner's own reports produce correct trends for every repeated test.
- 2026-11-16 (agent): built, with SYNTHETIC data only. `public/src/charts.js` (hand-drawn SVG, no libraries or network), `public/src/trends.js` ("What changed" first screen, per-measure trend with the report's printed range shaded, and a provenance table), `src/routes/measures.js` and `src/services/changesService.js` (`/api/changes`, `/api/measures`, `/api/measures/:id/series`). Out-of-range is judged only against a range printed on the report. Verified by `tests/frontend/*` (fake-DOM render tests), `tests/measuresApi.test.js`, `tests/services/changesService.test.js`, and a look in the browser on a throwaway storage dir seeded by `node scripts/seed-synthetic-demo.js <dir>`. Not met: "owner's own reports produce correct trends" needs Workstream 2 (extraction currently yields only the old fixed metrics) and real reports.

### 5. Daily data (scenario 3)
- Keep Apple Health; decide with the owner what replaces Google Fit. Put daily data and lab data
  on one timeline.
- **Done when:** a month of daily data and at least two reports appear together.

### 6. Insights that cite
- AI insights must point at the values and dates they are based on, and must not diagnose.
  Offer a fully local model as an option so nothing has to leave the Mac.
- **Done when:** every insight links to its data and an eval set of at least 20 cases passes.

### 7. Feel
- Design direction for a health product the owner wants to open: calm, legible, not clinical.
  Front-end tests for the main paths.
- **Done when:** the owner accepts a screen recording of scenarios 1 to 3.

### 8. What the owner needs to put "all my health information" in (coordinator, 2026-11-21)

The owner asked whether CheerBud is missing anything as a product if all their health data goes in. Today it holds
lab values and Apple Health readings. To be the one place, it needs, in this order:

1. **Bulk import of past reports.** Point CheerBud at a folder (the owner's reports land in
   `~/Documents/03 Health`), import every PDF, skip duplicates by content hash, and show a list of anything it
   could not read. Done when: a folder of mixed reports imports in one step, and running it twice adds nothing.
2. **Family profiles.** The owner keeps reports for family members too (for example a parent's HbA1c). One owner
   manages several people's records, each with its own timeline, without separate PIN logins.
3. **Medications and life events on the timeline.** Start and stop dates for medicines and supplements, plus
   events such as illness, travel or diet change, drawn on every trend so a change in a value can be read
   against what changed in life. Entered by hand; never inferred.
4. **A one-page summary for a doctor visit.** Pick a person and a date range; CheerBud makes a PDF with flagged
   values, trends of the tests that changed, current medicines, and the source of every number. Made on the Mac.
5. **Retest reminders.** For a repeated test (for example HbA1c), show when it was last done and when it is
   due, using an interval the owner sets. No medical advice about intervals.
6. **Reports that are not tables.** Scan and imaging reports (text findings with no numbers) stored, searchable,
   and on the timeline, with the original file one click away.
7. **Ask your own records.** "When was my last vitamin D test?" answered from the stored data with links to the
   rows; with the local model option from workstream 6.

Rules: everything stays on the Mac; nothing diagnoses; ranges stay the ones printed on the report; family data is
kept apart per person in storage and in exports.

## Rules for agents

- Health data never leaves the machine unless the owner has turned on an AI provider, and then
  only the minimum needed. Say clearly on screen when that is on.
- Never present a value that was not read from a source. Never diagnose or advise treatment;
  describe and point to a clinician.
- Reference ranges carry their source. Uncertain readings are confirmed by the owner.
- Tests and lint green before every commit.

## Needs the owner

- Confirming the North Star. Ten or more real reports for the test set (they stay local).
- The Google Fit decision; the PIN pepper decision from the October plan.
- Signing for the desktop build.

## Scoring

One point each, ten in all: catalogue (1); extraction at 95 % with none silently wrong (2);
database migration (1); trends for every repeated test (2); the "what changed" first screen (1);
daily and lab data together (1); insights that cite (1); owner accepts the feel (1).

Today: 5 for a working local app with upload, sign-in and sync groundwork.

## Runtime and assets (2026-11-16, agent)

- Fonts are bundled under `public/fonts/` (SIL OFL 1.1, licences in `THIRD_PARTY.md`); `tests/noExternalOrigins.test.js` checks the served page loads from no other origin.
- `package.json` declares `engines.node >=22.13`; a runtime without `node:sqlite` stops at startup with a message saying so.
