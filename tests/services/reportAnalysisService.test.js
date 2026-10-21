import { expect, test } from "vitest";
import path from "node:path";

import { analyzeReportFile } from "../../src/services/reportAnalysisService.js";

test("metrics are extracted from a PDF report", async () => {
  const analysis = await analyzeReportFile({
    filePath: path.resolve("tests/fixtures/lab-report.pdf"),
    mimeType: "application/pdf",
    notes: "",
    originalName: "lab-report.pdf",
    uploadedAt: "2026-10-01T09:00:00.000Z"
  });

  expect(analysis.parseWarning).toBeUndefined();
  expect(analysis.source).toBe("pdf");
  expect(analysis.metrics).toMatchObject({ steps: 8000, glucoseMgDl: 95, heartRateBpm: 72 });
});

test("a label with an unreadable value does not borrow the next line's number", async () => {
  const { extractMetricsFromText } = await import("../../src/services/reportAnalysisService.js");
  const ocrText = "Lab  report  2026-10-01\nSteps\nCalories   2100\nGlucose  95      dL\nHeart  rate 72   bpm";

  const { metrics, date } = extractMetricsFromText(ocrText, "2026-10-21");

  expect(date).toBe("2026-10-01");
  expect(metrics.steps).toBeUndefined();
  expect(metrics).toMatchObject({ calories: 2100, glucoseMgDl: 95, heartRateBpm: 72 });
});

test("a value on the line after its label is still read", async () => {
  const { extractMetricsFromText } = await import("../../src/services/reportAnalysisService.js");

  const { metrics } = extractMetricsFromText("Steps:\n  8,000\nWeight\n70 kg", "2026-10-21");

  expect(metrics).toMatchObject({ steps: 8000, weightKg: 70 });
});

test("a scanned PDF with no text layer falls back to local OCR", async () => {
  const analysis = await analyzeReportFile({
    filePath: path.resolve("tests/fixtures/scanned-report.pdf"),
    mimeType: "application/pdf",
    notes: "",
    originalName: "scanned-report.pdf",
    uploadedAt: "2026-10-21T09:00:00.000Z"
  });

  expect(analysis.source).toBe("liteparse");
  expect(analysis.metrics).toMatchObject({ glucoseMgDl: 95, heartRateBpm: 72, weightKg: 70 });
}, 30_000);
