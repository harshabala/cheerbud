// Extracts structured lab readings from report text or pages.
//
// Rules kept:
// - Every candidate row is resolved against the catalogue.
// - Recognised rows become structured readings with canonical measureId, unit,
//   the printed reference range (if present), and complete page/region provenance.
// - Uncertain or unrecognised rows are recorded with reason and provenance for owner
//   confirmation; values are never guessed.
// - Non-reading lines (patient metadata, headers, disclaimers) are ignored.

import { getCatalogue } from "../catalogue/index.js";

// Common medical units used to locate the boundary between value, unit, and reference range
const KNOWN_UNITS = [
  "mg/dL", "mg/dl", "g/dL", "g/dl", "g/L", "g/l",
  "uIU/mL", "uiu/ml", "uIU/ml", "mIU/L", "miu/l", "IU/mL", "iu/ml",
  "10^3/uL", "10^3/ul", "10^6/uL", "10^6/ul", "10^12/L", "10^9/L", "lakh/uL",
  "10³ / µL", "10³/µL", "10^3 / uL", "10^6 / uL",
  "U/L", "u/l", "U/l",
  "ng/mL", "ng/ml", "ug/L", "ug/l", "pg/mL", "pg/ml", "ng/L", "ng/l",
  "pg/dL", "pg/dl", "ng/dL", "ng/dl", "ug/dL", "ug/dl",
  "mmol/L", "mmol/l", "umol/L", "umol/l", "mEq/L", "meq/l", "pmol/L", "pmol/l",
  "mmol/mol",
  "%", "fL", "fl", "pg", "mm/h", "mm/hr", "mm/H",
  "mL/min/1.73m2", "ml/min/1.73m2",
  "/HPF", "/hpf", "/uL", "/ul", "cells/uL", "cells/ul",
  "mmHg", "mmhg", "kPa", "kpa", "bpm", "kg", "steps", "kcal"
];

// Sort units by length descending so longer composite units match before shorter substrings (e.g. "mg/dL" before "g")
const ESCAPED_UNITS = KNOWN_UNITS
  .slice()
  .sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");

// Header and metadata markers that never represent lab test rows
const METADATA_LINE_PREFIXES = /^(patient|doctor|physician|consultant|hospital|clinic|laboratory|lab|sample|specimen|collection|reported|received|registration|mrn|barcode|age|gender|sex|referred|department|bill|invoice|page|disclaimer|method|note|notes|interpretation|comment|comments|signature)\b/i;
const TABLE_HEADER_PREFIXES = /^(test\s*name|investigation|parameter|analyte|test\s*description|profile|panel)\b/i;

export function parseReferenceRange(text) {
  if (!text) return null;
  const raw = String(text).trim();
  if (!raw) return null;

  // Range: "13.0 - 17.0", "13.0-17.0", "13.0 to 17.0"
  const rangeMatch = raw.match(/([<>]?\s*[\d,]+(?:\.\d+)?)\s*(?:-|–|—|to)\s*([<>]?\s*[\d,]+(?:\.\d+)?)/i);
  if (rangeMatch) {
    const lowNum = Number(rangeMatch[1].replace(/[<>, ]/g, ""));
    const highNum = Number(rangeMatch[2].replace(/[<>, ]/g, ""));
    return {
      low: Number.isFinite(lowNum) ? lowNum : null,
      high: Number.isFinite(highNum) ? highNum : null,
      text: rangeMatch[0].trim()
    };
  }

  // Upper bound: "< 200", "<= 200", "<200", "up to 200", "less than 200"
  const upperMatch = raw.match(/(?:<=?|less\s*than|up\s*to)\s*([\d,]+(?:\.\d+)?)/i);
  if (upperMatch) {
    const highNum = Number(upperMatch[1].replace(/,/g, ""));
    return {
      low: null,
      high: Number.isFinite(highNum) ? highNum : null,
      text: upperMatch[0].trim()
    };
  }

  // Lower bound: "> 40", ">= 40", ">40", "greater than 40", "more than 40"
  const lowerMatch = raw.match(/(?:>=?|greater\s*than|more\s*than)\s*([\d,]+(?:\.\d+)?)/i);
  if (lowerMatch) {
    const lowNum = Number(lowerMatch[1].replace(/,/g, ""));
    return {
      low: Number.isFinite(lowNum) ? lowNum : null,
      high: null,
      text: lowerMatch[0].trim()
    };
  }

  // Textual descriptors: "Negative", "Normal", "Non-reactive", "Nil"
  if (/^(negative|normal|non-reactive|nil|absent)\b/i.test(raw)) {
    return { low: null, high: null, text: raw };
  }

  return null;
}

export function parseLabLine(line, { catalogue = getCatalogue() } = {}) {
  const trimmed = String(line || "").trim();
  if (!trimmed) return null;

  if (METADATA_LINE_PREFIXES.test(trimmed) || TABLE_HEADER_PREFIXES.test(trimmed)) {
    return null;
  }

  // 1. Markdown table row: | Test | Value | Unit | Range | [Flag] |
  if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
    const cells = trimmed
      .split("|")
      .map((c) => c.trim())
      .filter((c, idx, arr) => idx > 0 && idx < arr.length - 1);

    if (cells.length >= 2) {
      if (/^[-:\s]+$/.test(cells.join(""))) return null; // Separator row
      if (TABLE_HEADER_PREFIXES.test(cells[0])) return null;

      const label = cells[0];
      let value = cells[1];
      let unit = cells[2] || null;
      let rangeText = cells[3] || null;
      const flag = cells[4] || null;

      // Sometimes value and unit are in the same cell: "14.5 g/dL"
      const valUnitMatch = value.match(/^([<>]?\s*[\d,]+(?:\.\d+)?)\s+([a-zA-Z%µu/^0-9]+)$/);
      if (valUnitMatch) {
        value = valUnitMatch[1];
        if (!unit) unit = valUnitMatch[2];
      }

      const norm = catalogue.normaliseReading({ label, value, unit });
      const range = parseReferenceRange(rangeText);

      return {
        label,
        value: norm.status === "recognised" ? norm.value : value,
        unit: norm.status === "recognised" ? norm.unit : unit,
        range,
        flag: flag ? flag.trim() : null,
        catalogueMatch: norm.status === "recognised" ? norm.entry.id : null,
        status: norm.status,
        reason: norm.reason
      };
    }
  }

  // 2. Whitespace-delimited tabular line
  // Example: "Hemoglobin 14.5 g/dL 13.0 - 17.0"
  // Example: "Total Cholesterol 195 mg/dL < 200 HIGH"
  // Example: "TSH 2.10 uIU/mL 0.40 - 4.20 Normal"
  const linePattern = new RegExp(
    `^(.+?)[\\s:]+([<>]?\\s*[\\d,]+(?:\\.\\d+)?)\\s+(${ESCAPED_UNITS})(?:\\s+(.*?))?$`,
    "i"
  );
  const match = trimmed.match(linePattern);

  if (match) {
    const rawLabel = match[1].replace(/[:\-–—]+$/, "").trim();
    const rawValStr = match[2].trim();
    const rawUnit = match[3].trim();
    const rest = (match[4] || "").trim();

    // Check if the label looks like a non-test sentence
    if (METADATA_LINE_PREFIXES.test(rawLabel)) return null;

    let flag = null;
    let rangeStr = rest;
    const flagMatch = rest.match(/\b(HIGH|LOW|CRITICAL|ABNORMAL|NORMAL|DESIRABLE|BORDERLINE|OPTIMAL|ALERT)\b/i);
    if (flagMatch) {
      flag = flagMatch[1].toUpperCase();
      rangeStr = rest.replace(flagMatch[0], "").trim();
    }

    const range = parseReferenceRange(rangeStr);
    const norm = catalogue.normaliseReading({ label: rawLabel, value: rawValStr, unit: rawUnit });

    return {
      label: rawLabel,
      value: norm.status === "recognised" ? norm.value : rawValStr,
      unit: norm.status === "recognised" ? norm.unit : rawUnit,
      range,
      flag,
      catalogueMatch: norm.status === "recognised" ? norm.entry.id : null,
      status: norm.status,
      reason: norm.reason
    };
  }

  // 3. Unit-less lab test lines (e.g. Specific Gravity, Urine pH, BUN/Creatinine Ratio)
  // Example: "Specific Gravity 1.018 1.005 - 1.030"
  // Example: "Urine pH 6.0 4.5 - 8.0"
  // Example: "BUN / Creatinine Ratio 16.3 10 - 20"
  const unitlessPattern = /^(.+?)[\s:]+([<>]?\s*[\d,]+(?:\.\d+)?)(?:\s+([0-9.<>\s\-–—to]+))?$/i;
  const unitlessMatch = trimmed.match(unitlessPattern);

  if (unitlessMatch) {
    const rawLabel = unitlessMatch[1].replace(/[:\-–—]+$/, "").trim();
    const rawValStr = unitlessMatch[2].trim();
    const rest = (unitlessMatch[3] || "").trim();

    if (!METADATA_LINE_PREFIXES.test(rawLabel)) {
      const norm = catalogue.normaliseReading({ label: rawLabel, value: rawValStr, unit: null });
      if (norm.status === "recognised" && norm.unit === null) {
        const range = parseReferenceRange(rest);
        return {
          label: rawLabel,
          value: norm.value,
          unit: null,
          range,
          flag: null,
          catalogueMatch: norm.entry.id,
          status: "recognised"
        };
      }
    }
  }

  // 4. Textual lab test lines (e.g. Urine Pus Cells "1-2 /HPF", Urine RBC "0-1 /HPF", Urine Albumin "Nil")
  const textPattern = new RegExp(`^(.+?)[\\s:]+(\\S+(?:\\s*-\\s*\\S+)?)\\s+(${ESCAPED_UNITS})(?:\\s+(.*?))?$`, "i");
  const textMatch = trimmed.match(textPattern);

  if (textMatch) {
    const rawLabel = textMatch[1].replace(/[:\-–—]+$/, "").trim();
    const rawValStr = textMatch[2].trim();
    const rawUnit = textMatch[3].trim();
    const rest = (textMatch[4] || "").trim();

    if (!METADATA_LINE_PREFIXES.test(rawLabel)) {
      const norm = catalogue.normaliseReading({ label: rawLabel, value: rawValStr, unit: rawUnit });
      if (norm.status === "recognised") {
        const range = parseReferenceRange(rest);
        return {
          label: rawLabel,
          value: norm.value,
          unit: norm.unit,
          range,
          flag: null,
          catalogueMatch: norm.entry.id,
          status: "recognised"
        };
      }
    }
  }

  return null;
}

export function extractReadingsFromPages(pages = [], { date, catalogue = getCatalogue() } = {}) {
  const readings = [];
  const seenEntries = new Set();

  for (const page of pages) {
    const pageNum = Number.isInteger(page.pageNum) ? page.pageNum : 1;
    const lines = String(page.text || "").split("\n");

    lines.forEach((rawLine, idx) => {
      const parsed = parseLabLine(rawLine, { catalogue });
      if (!parsed) return;

      // If already recorded on this exact report page with the same catalogue match, avoid duplicates
      const dedupKey = `${pageNum}:${parsed.catalogueMatch || parsed.label}`;
      if (seenEntries.has(dedupKey)) return;
      seenEntries.add(dedupKey);

      const reading = {
        label: parsed.label,
        value: parsed.value,
        unit: parsed.unit,
        range: parsed.range,
        page: pageNum,
        region: { line: idx + 1, text: rawLine.trim() },
        confidence: parsed.status === "recognised" ? 0.95 : 0.6
      };

      if (date) reading.date = date;
      if (parsed.status !== "recognised") {
        reading.unrecognised = true;
        reading.reason = parsed.reason;
      }

      readings.push(reading);
    });
  }

  return readings;
}

export function extractReadingsFromText(text, options = {}) {
  return extractReadingsFromPages([{ pageNum: 1, text }], options);
}
