import { describe, expect, test } from "vitest";
import { buildChartModel, CHART, describeChart, niceTicks, renderTrendChart } from "../../public/src/charts.js";
import { createFakeDocument, byTag } from "../helpers/fakeDom.js";

const pt = (observedOn, value, range = null, sourceKind = "synthetic") => ({ observedOn, value, range, provenance: { sourceKind } });

describe("niceTicks", () => {
  test("covers the range with round steps", () => {
    const t = niceTicks(4.2, 7.9);
    expect(t[0]).toBeLessThanOrEqual(4.2);
    expect(t.at(-1)).toBeGreaterThanOrEqual(7.9);
    expect(t.every((v, i) => i === 0 || v > t[i - 1])).toBe(true);
  });
  test("handles a flat series", () => {
    const t = niceTicks(5, 5);
    expect(t[0]).toBeLessThan(5);
    expect(t.at(-1)).toBeGreaterThan(5);
  });
});

describe("buildChartModel", () => {
  test("empty and text-only series are empty", () => {
    expect(buildChartModel([]).empty).toBe(true);
    expect(buildChartModel([{ observedOn: "2026-01-01", value: null, valueText: "Trace" }]).empty).toBe(true);
  });

  test("places points in date order inside the plot area, later dates to the right", () => {
    const m = buildChartModel([pt("2026-01-01", 10), pt("2026-03-01", 20), pt("2026-02-01", 15)].sort((a, b) => a.observedOn.localeCompare(b.observedOn)));
    expect(m.points.map((p) => p.value)).toEqual([10, 15, 20]);
    const xs = m.points.map((p) => p.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(xs[0]).toBe(CHART.left);
    expect(xs[2]).toBe(CHART.width - CHART.right);
    const ys = m.points.map((p) => p.y);
    expect(ys[0]).toBeGreaterThan(ys[2]); // higher value is higher on screen
    for (const p of m.points) {
      expect(p.y).toBeGreaterThanOrEqual(CHART.top);
      expect(p.y).toBeLessThanOrEqual(CHART.height - CHART.bottom);
    }
    expect(m.line.startsWith("M")).toBe(true);
  });

  test("spacing follows time, not index", () => {
    const m = buildChartModel([pt("2026-01-01", 1), pt("2026-01-02", 2), pt("2026-01-31", 3)]);
    const [a, b, c] = m.points.map((p) => p.x);
    expect(b - a).toBeLessThan((c - b) / 10);
  });

  test("the printed range becomes a shaded band, and the axis grows to include it", () => {
    const m = buildChartModel([pt("2026-01-01", 5.0, { low: 4, high: 5.6, text: "4.0 - 5.6" }), pt("2026-02-01", 5.2, { low: 4, high: 5.6, text: "4.0 - 5.6" })]);
    expect(m.bands).toHaveLength(2);
    const band = m.bands[0];
    expect(band.height).toBeGreaterThan(0);
    expect(band.text).toBe("4.0 - 5.6");
    const labels = m.yTicks.map((t) => Number(t.label));
    expect(Math.min(...labels)).toBeLessThanOrEqual(4);
    expect(Math.max(...labels)).toBeGreaterThanOrEqual(5.6);
    // the point sits inside its band
    expect(m.points[0].y).toBeGreaterThanOrEqual(band.y);
    expect(m.points[0].y).toBeLessThanOrEqual(band.y + band.height);
  });

  test("no printed range means no band; open-ended ranges shade to the edge", () => {
    expect(buildChartModel([pt("2026-01-01", 1), pt("2026-02-01", 2)]).bands).toEqual([]);
    const m = buildChartModel([pt("2026-01-01", 90, { low: null, high: 100, text: "< 100" }), pt("2026-02-01", 80, { low: null, high: 100, text: "< 100" })]);
    expect(m.bands[0].y + m.bands[0].height).toBeCloseTo(CHART.height - CHART.bottom, 5);
  });

  test("flags a point outside its own printed range only", () => {
    const m = buildChartModel([pt("2026-01-01", 120, { low: null, high: 100 }), pt("2026-02-01", 90, { low: null, high: 100 }), pt("2026-03-01", 500)]);
    expect(m.points.map((p) => p.outside)).toEqual([true, false, false]);
  });

  test("a single reading is a dot with no line", () => {
    const m = buildChartModel([pt("2026-01-01", 7)]);
    expect(m.points).toHaveLength(1);
    expect(m.line).toBe("");
    expect(m.xTicks).toHaveLength(1);
  });
});

describe("renderTrendChart", () => {
  const doc = createFakeDocument();
  test("draws an accessible svg with a line, dots and a band", () => {
    const model = buildChartModel([pt("2026-01-01", 5.0, { low: 4, high: 5.6 }), pt("2026-02-01", 6.1, { low: 4, high: 5.6 })]);
    const svg = renderTrendChart(doc, model, { name: "HbA1c", unit: "%" });
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe(describeChart("HbA1c", "%", model));
    expect(svg.getAttribute("aria-label")).toContain("2 readings");
    expect(byTag(svg, "path")).toHaveLength(1);
    expect(byTag(svg, "circle")).toHaveLength(2);
    expect(byTag(svg, "rect")).toHaveLength(2);
    expect(byTag(svg, "circle")[1].attrs.class).toContain("outside");
    expect(byTag(svg, "circle")[1].textContent).toContain("outside the range printed on the report");
  });
  test("an empty model draws nothing but still has a label", () => {
    const svg = renderTrendChart(doc, buildChartModel([]), { name: "X", unit: "" });
    expect(svg.children).toHaveLength(0);
    expect(svg.getAttribute("aria-label")).toContain("no numeric readings");
  });
});
