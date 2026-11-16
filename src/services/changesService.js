// "What changed since last time": compares each measure's latest value with the one
// before it, and flags values outside the range printed on the report itself.
// Descriptive only. It never interprets what a change means.
import { getCatalogue } from "../catalogue/index.js";

function rangeFlag(point) {
  const r = point?.range;
  if (!r || typeof point.value !== "number") return null;
  if (typeof r.low === "number" && point.value < r.low) return "below";
  if (typeof r.high === "number" && point.value > r.high) return "above";
  return null;
}

export function describeMeasure(measureStore, userId, measureId, catalogue = getCatalogue()) {
  const entry = catalogue.getEntry(measureId);
  const [latest, previous] = measureStore.getRecent(userId, measureId, 2);
  if (!latest) return null;
  const numeric = typeof latest.value === "number";
  const prevNumeric = previous && typeof previous.value === "number";
  const delta = numeric && prevNumeric ? Number((latest.value - previous.value).toFixed(6)) : null;
  return {
    measureId,
    name: entry?.name || measureId,
    category: entry?.category || null,
    kind: entry?.kind || null,
    unit: latest.unit,
    latest,
    previous: previous || null,
    delta,
    deltaPercent: delta !== null && previous.value !== 0 ? Number(((delta / Math.abs(previous.value)) * 100).toFixed(2)) : null,
    outOfRange: rangeFlag(latest)
  };
}

export function buildChanges(measureStore, userId, catalogue = getCatalogue()) {
  const items = measureStore.listMeasures(userId).map((m) => ({ ...describeMeasure(measureStore, userId, m.measureId, catalogue), count: m.count }));
  const synthetic = items.some((i) => i.latest.provenance.sourceKind === "synthetic" || i.previous?.provenance.sourceKind === "synthetic");
  return {
    synthetic,
    outsideRange: items.filter((i) => i.outOfRange),
    changed: items.filter((i) => i.delta !== null && i.delta !== 0).sort((a, b) => Math.abs(b.deltaPercent ?? 0) - Math.abs(a.deltaPercent ?? 0)),
    measures: items
  };
}
