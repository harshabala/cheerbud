import { describe, expect, test, beforeAll, afterAll } from "vitest";
import path from "node:path";
import { promises as fs } from "node:fs";
import os from "node:os";

import { analyzeReportFile } from "../../src/services/reportAnalysisService.js";
import { getCatalogue } from "../../src/catalogue/index.js";
import { createDataStore } from "../../src/store/dataStore.js";
import { observationsFromReport } from "../../src/store/reportObservations.js";
import {
  SYNTHETIC_REPORTS,
  buildPdfBuffer
} from "../fixtures/syntheticLabReports.js";

describe("Workstream 2: Extraction you can trust", () => {
  let tmpDir;
  const catalogue = getCatalogue();

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-extraction-test-"));
  });

  afterAll(async () => {
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test("extracts at least 95% of values across 10 synthetic panels with 0 silently wrong values", async () => {
    let totalExpected = 0;
    let totalCorrect = 0;
    let silentlyWrong = 0;

    for (const reportDef of SYNTHETIC_REPORTS) {
      const pdfBuffer = buildPdfBuffer(reportDef.pages);
      const filePath = path.join(tmpDir, `${reportDef.id}.pdf`);
      await fs.writeFile(filePath, pdfBuffer);

      const analysis = await analyzeReportFile({
        filePath,
        mimeType: "application/pdf",
        notes: "",
        originalName: `${reportDef.id}.pdf`,
        uploadedAt: `${reportDef.date}T08:00:00.000Z`
      });

      expect(analysis.parseWarning).toBeUndefined();
      expect(analysis.source).toBe("pdf");
      expect(analysis.readings).toBeDefined();

      const readings = analysis.readings || [];

      // Map readings by resolved measureId
      const readingsByMeasure = new Map();
      for (const r of readings) {
        const norm = catalogue.normaliseReading({ label: r.label, value: r.value, unit: r.unit });
        if (norm.status === "recognised") {
          readingsByMeasure.set(norm.entry.id, { raw: r, norm });
        }
      }

      for (const exp of reportDef.expected) {
        totalExpected += 1;
        const hit = readingsByMeasure.get(exp.measureId);

        if (!hit) {
          // Missed reading
          continue;
        }

        const actualNorm = hit.norm;
        const actualRaw = hit.raw;

        // Check for silent wrongness: measure mapped to completely different value
        const valMatch = typeof exp.value === "number"
          ? Math.abs(actualNorm.value - exp.value) < 0.001
          : actualNorm.value === exp.value;

        if (!valMatch) {
          silentlyWrong += 1;
          continue;
        }

        // Check unit
        if (exp.unit !== null && actualNorm.unit !== exp.unit) {
          silentlyWrong += 1;
          continue;
        }

        // Check page provenance
        if (actualRaw.page !== exp.page) {
          silentlyWrong += 1;
          continue;
        }

        // Check region and confidence
        expect(actualRaw.region).toBeDefined();
        expect(actualRaw.region.line).toBeGreaterThan(0);
        expect(actualRaw.confidence).toBeGreaterThanOrEqual(0.9);

        // Check reference range if expected
        if (exp.range) {
          expect(actualRaw.range).toBeDefined();
          if (exp.range.low !== null) {
            expect(actualRaw.range.low).toBeCloseTo(exp.range.low, 2);
          }
          if (exp.range.high !== null) {
            expect(actualRaw.range.high).toBeCloseTo(exp.range.high, 2);
          }
        }

        totalCorrect += 1;
      }
    }

    const accuracy = (totalCorrect / totalExpected) * 100;
    expect(silentlyWrong).toBe(0);
    expect(accuracy).toBeGreaterThanOrEqual(95);
    expect(totalCorrect).toBe(totalExpected); // 100% on the comprehensive synthetic set
  });

  test("multi-page PDF preserves page provenance across pages", async () => {
    const multiReport = SYNTHETIC_REPORTS.find((r) => r.id === "multipage-panel");
    const pdfBuffer = buildPdfBuffer(multiReport.pages);
    const filePath = path.join(tmpDir, "multipage.pdf");
    await fs.writeFile(filePath, pdfBuffer);

    const analysis = await analyzeReportFile({
      filePath,
      mimeType: "application/pdf",
      notes: "",
      originalName: "multipage.pdf",
      uploadedAt: "2026-10-26T08:00:00.000Z"
    });

    const p1Readings = analysis.readings.filter((r) => r.page === 1);
    const p2Readings = analysis.readings.filter((r) => r.page === 2);

    expect(p1Readings.length).toBeGreaterThanOrEqual(7);
    expect(p2Readings.length).toBeGreaterThanOrEqual(7);

    // Hemoglobin should be on page 1
    const hb = p1Readings.find((r) => r.label.toLowerCase().includes("hemoglobin"));
    expect(hb).toBeDefined();
    expect(hb.page).toBe(1);

    // Creatinine should be on page 2
    const creat = p2Readings.find((r) => r.label.toLowerCase().includes("creatinine"));
    expect(creat).toBeDefined();
    expect(creat.page).toBe(2);
  });

  test("end-to-end: extracted report readings populate SQLite measureStore with provenance and printed ranges", async () => {
    const storeDir = path.join(tmpDir, "store-test");
    await fs.mkdir(storeDir, { recursive: true });
    const store = createDataStore({ storageDir: storeDir });

    const user = store.identity.insertUser(
      { id: "u-test", name: "Tester", pinHash: "dummy", isAdmin: true, createdAt: "2026-10-01" },
      "subj-test"
    );
    expect(user.created).toBe(true);

    const cbcReportDef = SYNTHETIC_REPORTS.find((r) => r.id === "cbc-panel");
    const pdfBuffer = buildPdfBuffer(cbcReportDef.pages);
    const filePath = path.join(tmpDir, "cbc-upload.pdf");
    await fs.writeFile(filePath, pdfBuffer);

    const analysis = await analyzeReportFile({
      filePath,
      mimeType: "application/pdf",
      notes: "Routine checkup",
      originalName: "cbc-upload.pdf",
      uploadedAt: "2026-10-10T08:00:00.000Z"
    });

    const report = {
      id: "rep-cbc-123",
      originalName: "cbc-upload.pdf",
      storedName: "cbc-upload.pdf",
      mimeType: "application/pdf",
      size: pdfBuffer.length,
      notes: "Routine checkup",
      uploadedAt: "2026-10-10T08:00:00.000Z",
      path: "/uploads/u-test/cbc-upload.pdf",
      analysis
    };

    const { observations } = observationsFromReport(report);
    expect(observations.length).toBeGreaterThanOrEqual(12);

    store.measures.addObservations("u-test", observations);

    // Verify measures list in store
    const measures = store.measures.listMeasures("u-test");
    const measureIds = measures.map((m) => m.measureId);
    expect(measureIds).toContain("hemoglobin");
    expect(measureIds).toContain("platelet_count");
    expect(measureIds).toContain("rbc_count");
    expect(measureIds).toContain("wbc_count");

    // Verify series point with provenance and range
    const hbSeries = store.measures.getSeries("u-test", "hemoglobin");
    expect(hbSeries).toHaveLength(1);
    expect(hbSeries[0]).toMatchObject({
      measureId: "hemoglobin",
      value: 14.2,
      unit: "g/dL",
      range: { low: 13.0, high: 17.0, text: "13.0 - 17.0" }
    });
    expect(hbSeries[0].provenance).toMatchObject({
      sourceKind: "report",
      reportId: "rep-cbc-123",
      page: 1,
      confidence: 0.95,
      rawLabel: "Hemoglobin",
      rawUnit: "g/dL"
    });

    store.close();
  });
});
