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
