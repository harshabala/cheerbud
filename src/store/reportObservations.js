// Turns a stored report's analysis into observations. Two shapes are understood:
// - legacy `analysis.metrics` (fixed keys from the current text extractor), and
// - `analysis.readings` (label/value/unit rows, optionally with page, region,
//   confidence and the range printed on the report), resolved through the catalogue.
// Anything that cannot be mapped is kept verbatim as a legacy record; nothing is
// dropped and nothing is guessed.
import { getCatalogue } from "../catalogue/index.js";

const LEGACY_MAP = {
  steps: { measureId: "steps", unit: "steps" },
  calories: { measureId: "active_energy", unit: "kcal" },
  sleepHours: { measureId: "sleep_duration", unit: "h" },
  heartRateBpm: { measureId: "heart_rate", unit: "bpm" },
  glucoseMgDl: { measureId: "blood_glucose", unit: "mg/dL" },
  weightKg: { measureId: "body_weight", unit: "kg" }
};

const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}/.test(s);
const day = (s) => s.slice(0, 10);

export function observationsFromReport(report, catalogue = getCatalogue()) {
  const analysis = report?.analysis || {};
  const metrics = analysis.metrics || {};
  const readings = Array.isArray(analysis.readings) ? analysis.readings : [];
  const observations = [];
  const legacy = [];
  const reportId = report?.id;
  const unmapped = (key, value, scope = "report.metric") => legacy.push({ scope, reportId, key, value });

  const observedOn = isDay(analysis.date) ? day(analysis.date) : isDay(report?.uploadedAt) ? day(report.uploadedAt) : null;
  const readAt = analysis.extractedAt || report?.uploadedAt || null;
  const base = (extra) => ({
    sourceKind: "report", reportId, readAt, extractor: analysis.source ?? null,
    extractorVersion: analysis.parserVersion ?? null, confidence: null, ...extra
  });

  if (!reportId || !observedOn || !readAt) {
    if (Object.keys(metrics).length) unmapped("analysis", analysis, "report.unplaceable");
    return { observations, legacy };
  }

  const push = (key, measureId, value, unit, extra = {}) =>
    observations.push({
      key: `report:${reportId}:${key}`, measureId, observedOn, value, unit,
      catalogueVersion: catalogue.version, provenance: base(extra)
    });

  const readingMeasureIds = new Set(
    readings
      .map((r) => catalogue.normaliseReading({ label: r?.label, value: r?.value, unit: r?.unit }))
      .filter((n) => n.status === "recognised")
      .map((n) => n.entry.id)
  );

  for (const [key, value] of Object.entries(metrics)) {
    if (key === "bloodPressure" && value && Number.isFinite(value.systolic) && Number.isFinite(value.diastolic)) {
      if (!readingMeasureIds.has("bp_systolic")) {
        push("bp_systolic", "bp_systolic", value.systolic, "mmHg", { rawLabel: key, rawValue: value.systolic, rawUnit: "mmHg" });
      }
      if (!readingMeasureIds.has("bp_diastolic")) {
        push("bp_diastolic", "bp_diastolic", value.diastolic, "mmHg", { rawLabel: key, rawValue: value.diastolic, rawUnit: "mmHg" });
      }
      continue;
    }
    const m = LEGACY_MAP[key];
    if (m && typeof value === "number" && Number.isFinite(value)) {
      if (!readingMeasureIds.has(m.measureId)) {
        push(`metric:${key}`, m.measureId, value, m.unit, { rawLabel: key, rawValue: value, rawUnit: m.unit });
      }
    } else {
      unmapped(key, value);
    }
  }

  readings.forEach((row, i) => {
    const norm = catalogue.normaliseReading({ label: row?.label, value: row?.value, unit: row?.unit });
    if (norm.status !== "recognised") {
      unmapped(`reading:${i}`, { ...row, reason: norm.reason }, "report.unrecognised_reading");
      return;
    }
    const isText = typeof norm.value === "string";
    const o = {
      key: `report:${reportId}:reading:${i}`, measureId: norm.entry.id, observedOn: isDay(row.date) ? day(row.date) : observedOn,
      unit: norm.unit, catalogueVersion: catalogue.version,
      ...(isText ? { valueText: norm.value } : { value: norm.value }),
      provenance: base({
        page: Number.isInteger(row.page) ? row.page : null, region: row.region ?? null,
        confidence: typeof row.confidence === "number" ? row.confidence : null,
        rawLabel: String(row.label), rawValue: row.value, rawUnit: row.unit ?? null
      })
    };
    // The range printed on the report is the only range stored.
    if (row.range && (row.range.low != null || row.range.high != null || row.range.text)) {
      o.range = { low: Number.isFinite(row.range.low) ? row.range.low : null, high: Number.isFinite(row.range.high) ? row.range.high : null, text: row.range.text ?? null };
    }
    observations.push(o);
  });

  return { observations, legacy };
}

// Daily points from an integration (e.g. Apple Health). Data derived from the
// reports themselves ("report-analysis") is kept as a legacy record, not re-counted.
export function observationsFromIntegration(name, integration, catalogue = getCatalogue()) {
  const data = integration?.data || {};
  const observations = [];
  const legacy = [];
  if (!integration || (!Object.keys(data).length && !integration.lastSync)) return { observations, legacy };
  if (data.source === "report-analysis" || integration.syncMode === "report-analysis") {
    legacy.push({ scope: "integration.derived", reportId: null, key: name, value: { lastSync: integration.lastSync ?? null, data } });
    return { observations, legacy };
  }
  const readAt = data.syncedAt || integration.lastSync;
  let usable = Boolean(readAt);
  for (const point of Array.isArray(data.trend) ? data.trend : []) {
    if (!usable || !isDay(point?.date)) { usable = false; break; }
    for (const [field, measureId, unit] of [["steps", "steps", "steps"], ["calories", "active_energy", "kcal"]]) {
      if (typeof point[field] === "number" && Number.isFinite(point[field])) {
        observations.push({
          key: `integration:${name}:${day(point.date)}:${measureId}`, measureId, observedOn: day(point.date), value: point[field], unit,
          catalogueVersion: catalogue.version,
          provenance: { sourceKind: "integration", integration: name, readAt, rawLabel: field, rawValue: point[field], rawUnit: unit }
        });
      }
    }
  }
  // Keep the whole integration payload so nothing is lost, including totals.
  legacy.push({ scope: "integration.raw", reportId: null, key: name, value: { lastSync: integration.lastSync ?? null, data } });
  return { observations: usable ? observations : [], legacy };
}
