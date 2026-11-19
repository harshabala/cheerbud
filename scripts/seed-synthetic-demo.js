// Usage: CHEERBUD_PEPPER=<any> node scripts/seed-synthetic-demo.js <empty-storage-dir>
// Creates a throwaway storage directory holding one demo user (PIN 1234), SYNTHETIC
// report PDFs with extracted lab results, and synthetic time-series readings,
// so the dashboard, reports, and charts can be looked at without any real health data.
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import crypto from "node:crypto";
import { createDataStore } from "../src/store/dataStore.js";
import { hashPin } from "../src/auth/pin.js";
import { buildSyntheticDemo } from "../src/devtools/syntheticDemo.js";
import { buildPdfBuffer, SYNTHETIC_REPORTS } from "../tests/fixtures/syntheticLabReports.js";
import { extractReadingsFromPages } from "../src/services/labReportExtractor.js";
import { observationsFromReport } from "../src/store/reportObservations.js";

const dir = process.argv[2] && path.resolve(process.argv[2]);
if (!dir) {
  console.error("Pass an empty storage directory to create.");
  process.exit(1);
}
if (existsSync(path.join(dir, "app-state.json")) || existsSync(path.join(dir, "identity.db"))) {
  console.error("Refusing: that directory already holds CheerBud data.");
  process.exit(1);
}
await mkdir(dir, { recursive: true });
const pepper = process.env.CHEERBUD_PEPPER || "dev-pepper-change-in-production-32chars!";
const store = createDataStore({ storageDir: dir });
const user = await store.createUser({ name: "Synthetic Demo", pinHash: await hashPin("1234", pepper) });

// Seed synthetic time-series history
const res = store.measures.addObservations(user.id, buildSyntheticDemo());

// Seed synthetic PDF lab reports with extracted results
const userUploadsDir = path.join(dir, "uploads", user.id);
await mkdir(userUploadsDir, { recursive: true });

const demoReportDefs = [
  SYNTHETIC_REPORTS[0], // CBC panel
  SYNTHETIC_REPORTS[2], // Lipid panel
  SYNTHETIC_REPORTS[6]  // Lipid follow-up
];

for (const repDef of demoReportDefs) {
  const pdfBuffer = buildPdfBuffer(repDef.pages);
  const filename = `${repDef.id}.pdf`;
  await writeFile(path.join(userUploadsDir, filename), pdfBuffer);

  const pages = repDef.pages.map((lines, idx) => ({
    pageNum: idx + 1,
    text: lines.join("\n")
  }));
  const readings = extractReadingsFromPages(pages, { date: repDef.date });

  const report = {
    id: crypto.randomUUID(),
    originalName: `${repDef.name}.pdf`,
    storedName: filename,
    mimeType: "application/pdf",
    size: pdfBuffer.length,
    notes: "Synthetic panel for UI demonstration and verification.",
    uploadedAt: `${repDef.date}T08:30:00.000Z`,
    path: `/uploads/${encodeURIComponent(user.id)}/${encodeURIComponent(filename)}`,
    analysis: {
      extractedAt: `${repDef.date}T08:31:00.000Z`,
      source: "pdf",
      date: repDef.date,
      parserVersion: "2.0",
      readings,
      readingCount: readings.length,
      metrics: {},
      metricCount: 0
    }
  };

  await store.addReport(user.id, report);
  const obs = observationsFromReport(report);
  if (obs.observations.length > 0) {
    store.measures.addObservations(user.id, obs.observations, obs.legacy);
  }
}

store.close();
console.log(`Seeded ${res.inserted} SYNTHETIC values and ${demoReportDefs.length} lab report PDFs for "Synthetic Demo" (PIN 1234) in ${dir}`);
