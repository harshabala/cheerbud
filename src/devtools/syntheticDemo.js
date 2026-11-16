// SYNTHETIC demo data for development and tests. Every value is invented; every row
// carries sourceKind "synthetic" so the interface labels it and it can never pass as
// a person's own reading.
const readAt = "2026-01-01T00:00:00.000Z";
const P = (label, unit) => ({ sourceKind: "synthetic", readAt, extractor: "synthetic-demo", extractorVersion: "1", confidence: 1, rawLabel: label, rawUnit: unit });

export function buildSyntheticDemo() {
  const out = [];
  const add = (key, measureId, observedOn, value, unit, range) =>
    out.push({ key: `synthetic:${key}`, measureId, observedOn, value, unit, ...(range ? { range } : {}), provenance: P(measureId, unit) });

  [["2025-03-10", 5.4], ["2025-09-12", 5.7], ["2026-01-08", 6.0], ["2026-05-14", 5.8]]
    .forEach(([d, v], i) => add(`hba1c${i}`, "hba1c", d, v, "%", { low: 4.0, high: 5.6, text: "4.0 - 5.6 (synthetic)" }));
  [["2025-03-10", 128], ["2025-09-12", 112], ["2026-01-08", 98], ["2026-05-14", 91]]
    .forEach(([d, v], i) => add(`ldl${i}`, "ldl_cholesterol", d, v, "mg/dL", { low: null, high: 100, text: "< 100 (synthetic)" }));
  [["2025-03-10", 13.2], ["2025-09-12", 13.6], ["2026-05-14", 13.9]]
    .forEach(([d, v], i) => add(`hb${i}`, "hemoglobin", d, v, "g/dL", { low: 12.0, high: 15.5, text: "12.0 - 15.5 (synthetic)" }));
  [["2025-09-12", 19], ["2026-05-14", 28]]
    .forEach(([d, v], i) => add(`vitd${i}`, "vitamin_d_25oh", d, v, "ng/mL", { low: 30, high: 100, text: "30 - 100 (synthetic)" }));
  add("tg0", "triglycerides", "2026-05-14", 140, "mg/dL"); // no printed range on purpose

  for (let i = 0; i < 30; i++) {
    const day = new Date(Date.UTC(2026, 4, 1 + i)).toISOString().slice(0, 10);
    add(`steps${i}`, "steps", day, 5000 + ((i * 937) % 6000), "steps");
    add(`weight${i}`, "body_weight", day, Number((70 - i * 0.03 + ((i * 7) % 5) * 0.05).toFixed(2)), "kg");
    add(`rhr${i}`, "resting_heart_rate", day, 60 + ((i * 3) % 7), "bpm");
  }
  return out;
}
