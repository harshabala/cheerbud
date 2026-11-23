import { describe, expect, test, vi } from "vitest";
import {
  evaluateReadingStatus,
  formatBytes,
  renderReadingsTable,
  renderReports,
  summarizeExtractedMetrics
} from "../../public/src/reportsView.js";
import { byTag, createFakeDocument } from "../helpers/fakeDom.js";

describe("formatBytes", () => {
  test("formats byte sizes cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(15360)).toBe("15 KB");
  });
});

describe("summarizeExtractedMetrics", () => {
  test("formats lab readings and flags out of printed range count", () => {
    const report = {
      analysis: {
        readings: [
          { label: "Hemoglobin", value: 14.5, unit: "g/dL", range: { low: 13.5, high: 17.5 } },
          { label: "Glucose", value: 130, unit: "mg/dL", range: { low: 70, high: 99 } }
        ]
      }
    };
    const summary = summarizeExtractedMetrics(report);
    expect(summary).toContain("2 lab readings");
    expect(summary).toContain("1 outside printed range");
  });

  test("handles reports with no metrics or readings", () => {
    expect(summarizeExtractedMetrics({})).toBe("No metrics detected");
    expect(summarizeExtractedMetrics({ analysis: {} })).toBe("No metrics detected");
  });

  test("formats legacy metrics when present", () => {
    const report = {
      analysis: {
        metrics: { steps: 8500, calories: 450, sleepHours: 7.5 }
      }
    };
    const summary = summarizeExtractedMetrics(report);
    expect(summary).toContain("Steps: 8500");
    expect(summary).toContain("Calories: 450");
    expect(summary).toContain("Sleep: 7.5h");
  });
});

describe("evaluateReadingStatus", () => {
  test("classifies values relative to printed reference range", () => {
    expect(evaluateReadingStatus({ value: 12, range: { low: 10, high: 20 } })).toEqual({
      status: "in-range",
      label: "In range"
    });
    expect(evaluateReadingStatus({ value: 8, range: { low: 10, high: 20 } })).toEqual({
      status: "low",
      label: "Low"
    });
    expect(evaluateReadingStatus({ value: 25, range: { low: 10, high: 20 } })).toEqual({
      status: "high",
      label: "High"
    });
    expect(evaluateReadingStatus({ value: 15, range: null })).toEqual({
      status: "recorded",
      label: "Recorded"
    });
  });
});

describe("renderReadingsTable", () => {
  test("renders all reading attributes with safe text content", () => {
    const doc = createFakeDocument();
    const readings = [
      {
        label: "Platelet Count",
        value: 250,
        unit: "K/uL",
        range: { low: 150, high: 450, text: "150 - 450 K/uL" },
        provenance: { pageNum: 1, line: 12 }
      },
      {
        label: "Fasting Blood Sugar",
        value: 115,
        unit: "mg/dL",
        range: { low: 70, high: 99, text: "70 - 99 mg/dL" },
        provenance: { pageNum: 2, line: 4 }
      }
    ];

    const table = renderReadingsTable(doc, readings);
    const text = table.textContent;
    expect(text).toContain("Platelet Count");
    expect(text).toContain("250 K/uL");
    expect(text).toContain("150 - 450 K/uL");
    expect(text).toContain("Page 1, line 12");
    expect(text).toContain("In range");

    expect(text).toContain("Fasting Blood Sugar");
    expect(text).toContain("115 mg/dL");
    expect(text).toContain("High");
    expect(text).toContain("Page 2, line 4");

    const rows = byTag(table, "tr");
    expect(rows).toHaveLength(3); // 1 header + 2 data rows
  });
});

describe("renderReports", () => {
  test("shows empty state when no reports exist", () => {
    const doc = createFakeDocument();
    const container = doc.createElement("ul");
    renderReports(doc, container, []);
    expect(container.textContent).toContain("No reports uploaded yet.");
  });

  test("renders report item with expandable extracted readings details", () => {
    const doc = createFakeDocument();
    const container = doc.createElement("ul");
    const onOpenReport = vi.fn();

    const reports = [
      {
        id: "rep-1",
        originalName: "Synthetic_Lipid_Panel.pdf",
        uploadedAt: "2026-11-19T10:00:00Z",
        size: 15420,
        path: "/uploads/user-1/rep-1.pdf",
        analysis: {
          readings: [
            {
              label: "Total Cholesterol",
              value: 210,
              unit: "mg/dL",
              range: { low: null, high: 200, text: "< 200 mg/dL" },
              provenance: { pageNum: 1, line: 8 }
            }
          ]
        }
      }
    ];

    renderReports(doc, container, reports, { onOpenReport });
    const text = container.textContent;
    expect(text).toContain("Synthetic_Lipid_Panel.pdf");
    expect(text).toContain("1 lab reading");
    expect(text).toContain("1 outside printed range");
    expect(text).toContain("View extracted lab results (1 tests)");
    expect(text).toContain("Total Cholesterol");
    expect(text).toContain("210 mg/dL");
    expect(text).toContain("High");

    const links = byTag(container, "a");
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toBe("View Document");
    links[0].click();
    expect(onOpenReport).toHaveBeenCalledWith("/uploads/user-1/rep-1.pdf");
  });

  test("renders delete action and invokes onDeleteReport when provided", () => {
    const doc = createFakeDocument();
    const container = doc.createElement("ul");
    const onDeleteReport = vi.fn();

    const reports = [
      {
        id: "rep-2",
        originalName: "Blood_Test.pdf",
        uploadedAt: "2026-11-20T10:00:00Z",
        size: 8000
      }
    ];

    renderReports(doc, container, reports, { onDeleteReport });
    const buttons = byTag(container, "button");
    const deleteBtn = buttons.find((b) => b.textContent === "Delete");
    expect(deleteBtn).toBeDefined();
    deleteBtn.click();
    expect(onDeleteReport).toHaveBeenCalledWith(reports[0]);
  });
});
