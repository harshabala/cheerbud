# Owner Review Pack: "Import My Reports" Checklist

Goal: Load your real lab reports and daily health data locally in under 15 minutes so CheerBud can be verified on real data (unlocking the remaining North Star points).

> [!NOTE]
> Everything stays on your Mac. No health data leaves the machine unless you explicitly enable an external AI provider in Settings (or choose the `local` Ollama option).

---

## Before you start (2 minutes)

1. Start CheerBud locally from the repo root:
   ```bash
   npm run dev
   ```
   Or launch the desktop app:
   ```bash
   npm run desktop:dev
   ```
2. Sign in with your owner PIN (or create your local owner account if starting from a fresh storage directory).
3. Confirm you have **10+ real lab report PDFs** ready in a local folder (for example, `~/Documents/03 Health`).

---

## Step 1: Bulk import your real lab reports (3 minutes)

- [ ] Open the **Uploads** section in CheerBud.
- [ ] Enter your reports folder path (e.g. `~/Documents/03 Health`) in the **Bulk Import** form and submit.
- [ ] Verify the import summary shows:
  - Total PDFs scanned and imported.
  - Any unreadable or scanned-only files surfaced clearly (never silently guessed).
- [ ] **Idempotency check:** Run the bulk import on the same folder a second time and confirm duplicates are skipped by content hash (`0` new reports added).

---

## Step 2: Check extraction & catalogue coverage (3 minutes)

- [ ] Open **Recent Reports** and inspect 3–5 imported reports.
- [ ] For each report, verify:
  - Extracted test names, values, units, and printed reference ranges match the PDF.
  - Source page numbers are shown for provenance.
  - Any unrecognised or uncertain rows are surfaced for your confirmation rather than guessed.
- [ ] Note any lab test names or units from your real reports that showed up as unrecognised so they can be added to `src/catalogue/catalogue.json`.

---

## Step 3: Verify repeated-test trends (Scenario 1 & 2 — 3 minutes)

- [ ] Open **Trends / What Changed**.
- [ ] Confirm **What Changed** highlights measures that moved or fell outside the report's printed reference range.
- [ ] Click into at least 2 repeated tests (e.g. HbA1c, LDL Cholesterol, Hemoglobin, Vitamin D) and verify:
  - Every point from your imported reports appears on the timeline with the report's printed reference range shaded.
  - Hovering or inspecting the provenance table points back to the exact report and date.

---

## Step 4: Join daily data with lab results (Scenario 3 — 3 minutes)

- [ ] Import a month of **Apple Health** daily data (steps, sleep, resting heart rate, weight) via the Integrations / Apple Health bridge.
- [ ] Confirm daily readings and at least 2 lab reports appear on the same timeline in **Trends**.
- [ ] Record your decision on **Google Fit** (drop vs. replace, since Google Fit is shutting down).

---

## Step 5: Optional — Test cited AI insights (1 minute)

- [ ] Open **AI Settings** and select either:
  - `local` (Ollama on `127.0.0.1:11434`, keeps everything on your Mac), or
  - `gemini` / `openai` with your own key.
- [ ] Click **Generate Insights** and confirm every claim cites a report name, date, and value, with no diagnostic or treatment advice.

---

## Sign-off checklist (for `docs/plans/2026-11-13-north-star.md`)

Once checked above, the remaining 4 North Star points can be marked:
- [ ] **Trends for every repeated test (2 pts):** Real reports produce accurate trends for repeated tests.
- [ ] **Daily and lab data together (1 pt):** 1 month of daily data + 2+ reports on one timeline, plus Google Fit decision.
- [ ] **Owner accepts the feel (1 pt):** Scenarios 1–3 feel calm, legible, and useful.
