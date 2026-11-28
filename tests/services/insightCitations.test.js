import { describe, test, expect } from "vitest";
import { SYNTHETIC_REPORTS } from "../fixtures/syntheticLabReports.js";
import { SYNTHETIC_INSIGHT_CASES } from "../fixtures/syntheticInsightCases.js";
import { validateInsightCitation, scoreInsightCases } from "../../src/services/insightCitationService.js";
import { buildInsightsPrompt } from "../../src/services/llmService.js";

describe("insights that cite (workstream 6 eval)", () => {
  test("all 20 synthetic insight cases cite valid source reports, dates, and exact values without diagnosing", () => {
    expect(SYNTHETIC_INSIGHT_CASES).toHaveLength(20);

    const result = scoreInsightCases(SYNTHETIC_INSIGHT_CASES, SYNTHETIC_REPORTS);
    expect(result.failures).toEqual([]);
    expect(result.total).toBe(20);
    expect(result.passed).toBe(20);
    expect(result.failed).toBe(0);
    expect(result.score).toBe(1);
  });

  test("rejects an insight without citations", () => {
    const res = validateInsightCitation(
      { id: "bad-1", claim: "Your cholesterol is slightly elevated.", citations: [] },
      SYNTHETIC_REPORTS
    );
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => /citation/i.test(e))).toBe(true);
  });

  test("rejects an insight citing a non-existent report or mismatched value", () => {
    const missingReport = validateInsightCitation(
      {
        id: "bad-2",
        claim: "Unknown Report (2026-10-10) showed Hemoglobin at 14.2 g/dL.",
        citations: [{ reportId: "no-such-report", reportName: "Unknown Report", date: "2026-10-10", measureId: "hemoglobin", value: 14.2 }]
      },
      SYNTHETIC_REPORTS
    );
    expect(missingReport.valid).toBe(false);

    const wrongValue = validateInsightCitation(
      {
        id: "bad-3",
        claim: "Complete Blood Count (2026-10-10) showed Hemoglobin at 15.9 g/dL.",
        citations: [{ reportId: "cbc-panel", reportName: "Complete Blood Count", date: "2026-10-10", measureId: "hemoglobin", value: 15.9 }]
      },
      SYNTHETIC_REPORTS
    );
    expect(wrongValue.valid).toBe(false);
    expect(wrongValue.errors.some((e) => /value/i.test(e))).toBe(true);
  });

  test("rejects an insight whose claim text omits the cited value or report", () => {
    const missingValueInText = validateInsightCitation(
      {
        id: "bad-4",
        claim: "Complete Blood Count (2026-10-10) showed normal Hemoglobin.",
        citations: [{ reportId: "cbc-panel", reportName: "Complete Blood Count", date: "2026-10-10", measureId: "hemoglobin", value: 14.2 }]
      },
      SYNTHETIC_REPORTS
    );
    expect(missingValueInText.valid).toBe(false);

    const missingReportInText = validateInsightCitation(
      {
        id: "bad-5",
        claim: "Hemoglobin was 14.2 g/dL.",
        citations: [{ reportId: "cbc-panel", reportName: "Complete Blood Count", date: "2026-10-10", measureId: "hemoglobin", value: 14.2 }]
      },
      SYNTHETIC_REPORTS
    );
    expect(missingReportInText.valid).toBe(false);
  });

  test("rejects diagnostic or treatment-advice language", () => {
    const diagnostic = validateInsightCitation(
      {
        id: "bad-6",
        claim: "Lipid Profile (2026-10-12) LDL Cholesterol of 116 mg/dL means you have hyperlipidemia; start taking statins.",
        citations: [{ reportId: "lipid-panel", reportName: "Lipid Profile", date: "2026-10-12", measureId: "ldl_cholesterol", value: 116 }]
      },
      SYNTHETIC_REPORTS
    );
    expect(diagnostic.valid).toBe(false);
    expect(diagnostic.errors.some((e) => /diagnos|treatment/i.test(e))).toBe(true);
  });

  test("buildInsightsPrompt includes extracted lab readings and requires citations without diagnosing", () => {
    const prompt = buildInsightsPrompt({
      reports: [
        {
          originalName: "Lipid Profile.pdf",
          uploadedAt: "2026-10-12T08:00:00.000Z",
          analysis: {
            date: "2026-10-12",
            readings: [
              { measureId: "ldl_cholesterol", name: "LDL Cholesterol", value: 116, unit: "mg/dL", rangeText: "< 100", page: 1 }
            ]
          }
        }
      ],
      integrations: {}
    });

    expect(prompt).toContain("Lipid Profile.pdf");
    expect(prompt).toContain("2026-10-12");
    expect(prompt).toContain("116");
    expect(prompt).toMatch(/cite/i);
    expect(prompt).toMatch(/never diagnose/i);
  });
});
