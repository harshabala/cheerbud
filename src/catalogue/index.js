// Resolves a raw report label and unit to a catalogue entry and converts units.
//
// Rules this module keeps:
// - A label that is not in the catalogue is "unrecognised". It is never guessed.
// - An ambiguous label, a missing unit that is needed, or a unit the entry does not
//   list is also "unrecognised", with a reason, so a person can confirm it.
// - No reference ranges are produced here. The range printed on the report is the
//   range to show; the catalogue only carries names, units and conversions.
import { readFileSync } from "node:fs";

const SUPERSCRIPTS = { "²": "^2", "³": "^3", "¹": "^1" };

// Words that describe the specimen or method, not the test. Safe to drop when they
// sit alone inside brackets, or as a leading or trailing word.
const IGNORABLE_QUALIFIERS = new Set([
  "serum", "plasma", "whole blood", "edta", "calculated", "calc", "enzymatic", "colorimetric",
  "clia", "cmia", "eclia", "hplc", "jaffe", "ifcc", "ngsp", "dcct", "photometry", "method"
]);
const LEADING_FILLERS = new Set(["serum", "s", "plasma"]);
const TRAILING_FILLERS = new Set(["serum", "plasma", "level", "levels", "test", "estimation", "value"]);

export function normaliseLabel(raw) {
  return String(raw ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[µμ]/g, "u")
    .replace(/%/g, " percent ")
    .replace(/[.'`’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function normaliseUnit(raw) {
  // Superscripts first: NFKC would otherwise flatten "10³" into "103".
  let s = String(raw ?? "").replace(/[²³¹]/g, (ch) => SUPERSCRIPTS[ch]).normalize("NFKC").toLowerCase();
  s = s.replace(/[µμ]/g, "u");
  s = s.replace(/×/g, "x");
  s = s.replace(/\s+/g, "").replace(/\.(?=\D|$)/g, "");
  s = s.replace(/^x(?=\d)/, "");
  return s;
}

function roundClean(n) {
  return Number(n.toPrecision(12));
}

function validate(data) {
  if (!data || data.schema_version !== 1 || !Array.isArray(data.entries) || !data.units) {
    throw new Error("Catalogue file has an unsupported shape.");
  }
}

export function createCatalogue(data) {
  validate(data);

  const unitIndex = new Map();
  for (const [symbol, { variants = [] }] of Object.entries(data.units)) {
    for (const spelling of [symbol, ...variants]) {
      const key = normaliseUnit(spelling);
      const existing = unitIndex.get(key);
      if (existing && existing !== symbol) {
        throw new Error(`Unit spelling "${spelling}" maps to both ${existing} and ${symbol}.`);
      }
      unitIndex.set(key, symbol);
    }
  }

  const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
  const aliasIndex = new Map();
  for (const entry of data.entries) {
    for (const alias of [entry.name, entry.id.replace(/_/g, " "), ...entry.aliases]) {
      const key = normaliseLabel(alias);
      if (!key) continue;
      const list = aliasIndex.get(key) || [];
      if (!list.includes(entry)) list.push(entry);
      aliasIndex.set(key, list);
    }
  }

  function unitSymbol(rawUnit) {
    const key = normaliseUnit(rawUnit);
    if (!key) return { given: false, symbol: null };
    return { given: true, symbol: unitIndex.get(key) ?? null };
  }

  function unitRule(entry, symbol) {
    if (symbol === entry.unit) return { unit: symbol, factor: 1, offset: 0 };
    const conv = entry.conversions.find((c) => c.unit === symbol);
    return conv ? { unit: symbol, factor: conv.factor, offset: conv.offset || 0 } : null;
  }

  function acceptsUnit(entry, { given, symbol }) {
    if (entry.unit === null) return !given;
    return given && symbol !== null && unitRule(entry, symbol) !== null;
  }

  function lookupLabel(raw) {
    const text = String(raw ?? "");
    const whole = normaliseLabel(text);
    if (!whole) return [];
    const exact = aliasIndex.get(whole);
    if (exact) return exact;

    // Bracketed parts: every part that is not just a specimen/method word must
    // resolve, and all of them to the same entries ("Haemoglobin (Hb)").
    const parts = [];
    const outside = text.replace(/\(([^)]*)\)/g, (_m, inner) => {
      parts.push(inner);
      return " ";
    });
    if (parts.length) {
      const pieces = [outside, ...parts]
        .map(normaliseLabel)
        .filter((p) => p && !IGNORABLE_QUALIFIERS.has(p));
      if (pieces.length) {
        const resolved = pieces.map((p) => aliasIndex.get(p) || lookupStripped(p));
        if (resolved.every((r) => r && r.length)) {
          const first = resolved[0];
          if (resolved.every((r) => r.length === first.length && r.every((e) => first.includes(e)))) return first;
        }
        return [];
      }
    }
    return lookupStripped(whole);
  }

  function lookupStripped(normalised) {
    const tokens = normalised.split(" ");
    const variants = [];
    const dropLead = tokens.length > 1 && LEADING_FILLERS.has(tokens[0]) ? tokens.slice(1) : null;
    const dropTail = tokens.length > 1 && TRAILING_FILLERS.has(tokens.at(-1)) ? tokens.slice(0, -1) : null;
    if (dropLead) variants.push(dropLead);
    if (dropTail) variants.push(dropTail);
    if (dropLead && dropTail && dropLead.length > 1) variants.push(dropLead.slice(0, -1));
    for (const v of variants) {
      const hit = aliasIndex.get(v.join(" "));
      if (hit) return hit;
    }
    return [];
  }

  function unrecognised(reason, candidates) {
    return { status: "unrecognised", reason, ...(candidates ? { candidates: candidates.map((e) => e.id) } : {}) };
  }

  function resolveMeasure(label, unit) {
    const matches = lookupLabel(label);
    if (!matches.length) return unrecognised("unknown_label");

    const u = unitSymbol(unit);
    if (u.given && u.symbol === null) return unrecognised("unknown_unit", matches.length > 1 ? matches : undefined);

    const usable = matches.filter((entry) => acceptsUnit(entry, u));
    if (usable.length === 1) {
      const entry = usable[0];
      return {
        status: "recognised",
        entry,
        unit: entry.unit,
        conversion: u.given ? unitRule(entry, u.symbol) : { unit: null, factor: 1, offset: 0 }
      };
    }
    if (usable.length > 1) return unrecognised("ambiguous_label", usable);
    // Label matched but the unit does not fit any matching entry.
    if (!u.given) return unrecognised("unit_required", matches);
    return unrecognised("unknown_unit", matches.length > 1 ? matches : undefined);
  }

  // Converts a number into the entry's canonical unit; null if the entry does not
  // list that unit.
  function convertValue(entryId, value, fromUnit) {
    const entry = byId.get(entryId);
    const n = typeof value === "number" ? value : Number.NaN;
    if (!entry || !Number.isFinite(n)) return null;
    const u = unitSymbol(fromUnit);
    if (!acceptsUnit(entry, u)) return null;
    if (entry.unit === null) return n;
    const rule = unitRule(entry, u.symbol);
    return roundClean(n * rule.factor + rule.offset);
  }

  function normaliseReading({ label, value, unit }) {
    const resolved = resolveMeasure(label, unit);
    const original = { label, value, unit: unit ?? null };
    if (resolved.status !== "recognised") return { ...resolved, original };

    const { entry } = resolved;
    if (entry.value_type === "text") {
      if (typeof value !== "string" || !value.trim()) return { status: "unrecognised", reason: "invalid_value", original };
      return { status: "recognised", entry, value: value.trim(), unit: entry.unit, converted: false, original };
    }
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.replace(/,/g, "")) : Number.NaN;
    if (!Number.isFinite(n)) return { status: "unrecognised", reason: "invalid_value", original };
    const converted = resolved.conversion.unit !== null && resolved.conversion.unit !== entry.unit;
    const out = entry.unit === null ? n : roundClean(n * resolved.conversion.factor + resolved.conversion.offset);
    return { status: "recognised", entry, value: out, unit: entry.unit, converted, original };
  }

  return {
    version: data.catalogue_version,
    entries: data.entries,
    getEntry: (id) => byId.get(id) || null,
    resolveMeasure,
    convertValue,
    normaliseReading,
    normaliseUnit: (raw) => unitSymbol(raw).symbol,
    knownUnits: () => [...Object.keys(data.units)]
  };
}

// "120/80" (optionally "BP 120/80 mmHg") into the two catalogue measures.
// Returns null when the text is not a plausible blood pressure pair.
export function parseBloodPressure(text) {
  const m = String(text ?? "").match(/(?<![\d/])(\d{2,3})\s*\/\s*(\d{2,3})(?![\d/])/);
  if (!m) return null;
  const systolic = Number(m[1]);
  const diastolic = Number(m[2]);
  if (systolic <= diastolic || systolic < 50 || systolic > 300 || diastolic < 20 || diastolic > 200) return null;
  return { bp_systolic: systolic, bp_diastolic: diastolic };
}

let shared = null;
export function loadCatalogueData() {
  return JSON.parse(readFileSync(new URL("./catalogue.json", import.meta.url), "utf8"));
}
export function getCatalogue() {
  if (!shared) shared = createCatalogue(loadCatalogueData());
  return shared;
}
