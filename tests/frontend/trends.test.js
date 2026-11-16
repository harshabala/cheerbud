import { describe, expect, test, vi } from "vitest";
import { describeChange, initTrends, renderChanges, renderSeries } from "../../public/src/trends.js";
import { createFakeDocument, byTag } from "../helpers/fakeDom.js";

const prov = (over = {}) => ({ sourceKind: "report", reportId: "r1", page: 2, readAt: "2026-02-02T00:00:00Z", confidence: 0.92, integration: null, ...over });
const point = (observedOn, value, over = {}) => ({ observedOn, value, valueText: null, unit: "mg/dL", range: null, provenance: prov(), ...over });
const item = (over) => ({ measureId: "ldl_cholesterol", name: "LDL cholesterol", unit: "mg/dL", latest: point("2026-02-01", 120, { range: { low: null, high: 100, text: "< 100" } }), previous: point("2026-01-01", 90), delta: 30, deltaPercent: 33.33, outOfRange: "above", count: 2, ...over });
const changes = (over = {}) => ({ synthetic: false, outsideRange: [item()], changed: [item()], measures: [item()], ...over });

describe("describeChange", () => {
  test("describes direction, size and the previous date, with no judgement", () => {
    expect(describeChange(item())).toBe("Up 30 mg/dL (33.33%) since 2026-01-01");
    expect(describeChange(item({ delta: -5, deltaPercent: -4 }))).toBe("Down 5 mg/dL (4%) since 2026-01-01");
    expect(describeChange(item({ delta: 0 }))).toBe("No change since the previous reading");
    expect(describeChange(item({ delta: null, previous: null }))).toBe("First reading");
  });
});

describe("renderChanges", () => {
  test("lists what is outside the printed range and what changed, and selects on click", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    const onSelect = vi.fn();
    renderChanges(doc, box, changes(), { onSelect });
    const text = box.textContent;
    expect(text).toContain("Outside the printed range");
    expect(text).toContain("Above the range printed on the report (< 100)");
    expect(text).toContain("Changed since the previous reading");
    expect(text).not.toMatch(/diagnos|disease|treat|healthy|dangerous/i);
    const buttons = byTag(box, "button");
    expect(buttons).toHaveLength(2);
    buttons[0].click();
    expect(onSelect).toHaveBeenCalledWith("ldl_cholesterol");
  });

  test("says so when there is nothing outside range, and that unprinted ranges are not checked", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    renderChanges(doc, box, changes({ outsideRange: [], changed: [] }));
    expect(box.textContent).toContain("Readings with no printed range are not checked");
  });

  test("synthetic data is labelled; real data is not", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    renderChanges(doc, box, changes({ synthetic: true }));
    expect(box.textContent).toContain("SYNTHETIC DEMO DATA");
    renderChanges(doc, box, changes());
    expect(box.textContent).not.toContain("SYNTHETIC");
  });

  test("empty state asks for an upload and invents nothing", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    renderChanges(doc, box, { synthetic: false, outsideRange: [], changed: [], measures: [] });
    expect(box.textContent).toContain("No measurements yet");
    expect(byTag(box, "button")).toHaveLength(0);
  });

  test("values from a report are written as text, never as markup", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    renderChanges(doc, box, changes({ measures: [item({ name: "<img src=x onerror=alert(1)>" })], outsideRange: [], changed: [item({ name: "<img src=x onerror=alert(1)>" })] }));
    expect(box.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(byTag(box, "img")).toHaveLength(0);
  });
});

describe("renderSeries", () => {
  const series = (points, over = {}) => ({ measureId: "hba1c", name: "HbA1c", unit: "%", valueType: "number", points, ...over });

  test("draws the chart and a provenance table with the source, read date and confidence", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    renderSeries(doc, box, series([point("2026-01-01", 5.5, { unit: "%", range: { low: 4, high: 5.6, text: "4.0 - 5.6" } }), point("2026-02-01", 5.9, { unit: "%", provenance: prov({ confidence: null, page: null }) })]));
    expect(byTag(box, "svg")).toHaveLength(1);
    const rows = byTag(box, "tbody")[0].children;
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("4.0 - 5.6");
    expect(rows[0].textContent).toContain("Report, page 2");
    expect(rows[0].textContent).toContain("92%");
    expect(rows[1].textContent).toContain("not printed");
    expect(rows[1].textContent).toContain("not recorded");
    expect(box.textContent).toContain("Shaded band: the range printed on each report");
  });

  test("without a printed range it says none is shown", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    renderSeries(doc, box, series([point("2026-01-01", 5.5)]));
    expect(box.textContent).toContain("did not print a range");
  });

  test("text findings get a table but no line", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    renderSeries(doc, box, series([point("2026-01-01", null, { valueText: "Trace" })], { name: "Urine protein", unit: null, valueType: "text" }));
    expect(byTag(box, "svg")).toHaveLength(0);
    expect(box.textContent).toContain("text findings");
    expect(box.textContent).toContain("Trace");
  });

  test("synthetic points are labelled", () => {
    const doc = createFakeDocument();
    const box = doc.createElement("div");
    renderSeries(doc, box, series([point("2026-01-01", 5, { provenance: prov({ sourceKind: "synthetic" }) })]));
    expect(box.textContent).toContain("SYNTHETIC DEMO DATA");
    expect(box.textContent).toContain("Synthetic demo");
  });
});

describe("initTrends", () => {
  function pageDoc() {
    const doc = createFakeDocument();
    const els = { changesBody: doc.createElement("div"), trendDetail: doc.createElement("div"), measurePicker: doc.createElement("select") };
    doc.getElementById = (id) => els[id] || null;
    return { doc, els };
  }

  test("loads changes, fills the picker and opens the first out-of-range measure", async () => {
    const { doc, els } = pageDoc();
    const calls = [];
    const fetchJson = async (url) => {
      calls.push(url);
      if (url === "/api/changes") return changes();
      if (url === "/api/measures") return { measures: [{ measureId: "ldl_cholesterol", name: "LDL cholesterol" }] };
      return { measureId: "ldl_cholesterol", name: "LDL cholesterol", unit: "mg/dL", points: [point("2026-01-01", 90), point("2026-02-01", 120)] };
    };
    await initTrends(doc, fetchJson);
    expect(calls).toContain("/api/measures/ldl_cholesterol/series");
    expect(byTag(els.trendDetail, "svg")).toHaveLength(1);
    expect(els.measurePicker.children).toHaveLength(2);
    expect(els.measurePicker.value).toBe("ldl_cholesterol");
  });

  test("a failed request shows a message instead of throwing", async () => {
    const { doc, els } = pageDoc();
    await initTrends(doc, async () => { throw new Error("Time-series database unavailable"); });
    expect(els.changesBody.textContent).toContain("Time-series database unavailable");
  });
});
