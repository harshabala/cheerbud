import { describe, expect, test } from "vitest";
import { createCatalogue, getCatalogue, loadCatalogueData, normaliseLabel, normaliseUnit, parseBloodPressure } from "../../src/catalogue/index.js";

const cat = getCatalogue();
const data = loadCatalogueData();
const id = (label, unit) => {
  const r = cat.resolveMeasure(label, unit);
  return r.status === "recognised" ? r.entry.id : r;
};

describe("catalogue file integrity", () => {
  test("is versioned and has the required coverage", () => {
    expect(data.schema_version).toBe(1);
    expect(data.catalogue_version).toMatch(/^\d+\.\d+\.\d+$/);
    const categories = new Set(data.entries.map((e) => e.category));
    for (const c of ["complete_blood_count", "lipid_panel", "liver_panel", "kidney_panel", "thyroid", "glucose_hba1c", "vitamins", "iron_studies", "electrolytes", "urine_routine", "daily_readings"]) {
      expect(categories.has(c)).toBe(true);
    }
    const ids = data.entries.map((e) => e.id);
    for (const required of ["steps", "sleep_duration", "resting_heart_rate", "body_weight", "bp_systolic", "bp_diastolic", "vitamin_d_25oh", "vitamin_b12", "hba1c"]) {
      expect(ids).toContain(required);
    }
  });

  test("ids are unique and every entry is well formed", () => {
    expect(new Set(data.entries.map((e) => e.id)).size).toBe(data.entries.length);
    for (const e of data.entries) {
      expect(e.name, e.id).toBeTruthy();
      expect(["lab", "daily"]).toContain(e.kind);
      expect(["number", "text"]).toContain(e.value_type);
      expect(e.aliases.length, e.id).toBeGreaterThan(0);
      expect(Array.isArray(e.conversions)).toBe(true);
    }
  });

  test("every unit used by an entry is declared, and each conversion has a positive factor", () => {
    for (const e of data.entries) {
      if (e.unit !== null) expect(data.units[e.unit], `${e.id} unit ${e.unit}`).toBeDefined();
      for (const c of e.conversions) {
        expect(data.units[c.unit], `${e.id} conversion ${c.unit}`).toBeDefined();
        expect(c.factor).toBeGreaterThan(0);
        expect(c.unit).not.toBe(e.unit);
      }
    }
  });

  test("every declared unit is used by some entry", () => {
    const used = new Set();
    for (const e of data.entries) {
      if (e.unit) used.add(e.unit);
      e.conversions.forEach((c) => used.add(c.unit));
    }
    for (const unit of Object.keys(data.units)) expect(used.has(unit), unit).toBe(true);
  });

  test("no reference range is hard-coded as truth: typical_range is empty or fully cited", () => {
    for (const e of data.entries) {
      expect(Object.hasOwn(e, "reference_range")).toBe(false);
      if (e.typical_range === null) continue;
      expect(e.typical_range.source?.url, e.id).toMatch(/^https:\/\//);
      expect(e.typical_range.source?.title, e.id).toBeTruthy();
      expect(e.typical_range.note, e.id).toMatch(/varies/i);
    }
  });

  test("an alias shared by several entries is always disambiguated by unit", () => {
    const index = new Map();
    for (const e of data.entries) {
      for (const alias of [e.name, e.id.replace(/_/g, " "), ...e.aliases]) {
        const key = normaliseLabel(alias);
        const list = index.get(key) || new Set();
        list.add(e);
        index.set(key, list);
      }
    }
    for (const [alias, entries] of index) {
      if (entries.size < 2) continue;
      const list = [...entries];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = new Set([list[i].unit, ...list[i].conversions.map((c) => c.unit)]);
          const overlap = [list[j].unit, ...list[j].conversions.map((c) => c.unit)].filter((u) => a.has(u));
          expect(overlap, `alias "${alias}" is shared by ${list[i].id} and ${list[j].id} with overlapping units`).toEqual([]);
        }
      }
    }
  });

  test("a unit spelling that belongs to two units is rejected", () => {
    const bad = structuredClone(data);
    bad.units["mg/dL"].variants.push("g/l");
    expect(() => createCatalogue(bad)).toThrow(/maps to both/);
  });
});

describe("label aliases", () => {
  test.each([
    ["Haemoglobin", "g/dL", "hemoglobin"],
    ["HAEMOGLOBIN (Hb)", "gm/dl", "hemoglobin"],
    ["Hb", "gm%", "hemoglobin"],
    ["Hgb", "g/dL", "hemoglobin"],
    ["Total Leucocyte Count (TLC)", "/cumm", "wbc_count"],
    ["T.L.C", "cells/cumm", "wbc_count"],
    ["Total RBC Count", "mill/cumm", "rbc_count"],
    ["Platelet Count", "lakhs/cumm", "platelet_count"],
    ["P.C.V.", "%", "hematocrit"],
    ["Packed Cell Volume (PCV)", "%", "hematocrit"],
    ["S. Creatinine", "mg/dl", "creatinine"],
    ["Creatinine, Serum", "mg/dL", "creatinine"],
    ["SGPT (ALT)", "U/L", "alt"],
    ["S.G.O.T", "IU/L", "ast"],
    ["AST (SGOT)", "U/L", "ast"],
    ["Gamma GT", "U/L", "ggt"],
    ["Alkaline Phosphatase", "U/L", "alp"],
    ["Bilirubin - Total", "mg/dL", "bilirubin_total"],
    ["Bilirubin Direct", "mg/dL", "bilirubin_direct"],
    ["Serum Albumin", "g/dL", "albumin"],
    ["A/G Ratio", "", "ag_ratio"],
    ["Cholesterol - Total", "mg/dL", "total_cholesterol"],
    ["HDL Cholesterol", "mg/dL", "hdl_cholesterol"],
    ["LDL-C", "mg/dL", "ldl_cholesterol"],
    ["VLDL Cholesterol (calculated)", "mg/dL", "vldl_cholesterol"],
    ["Triglycerides", "mg/dL", "triglycerides"],
    ["TSH (3rd Generation)", "uIU/mL", "tsh"],
    ["Free T4", "ng/dL", "free_t4"],
    ["FT3", "pg/mL", "free_t3"],
    ["Fasting Blood Sugar", "mg/dL", "glucose_fasting"],
    ["F.B.S", "mg/dL", "glucose_fasting"],
    ["Glucose - Fasting", "mg/dL", "glucose_fasting"],
    ["Post Prandial Blood Sugar", "mg/dL", "glucose_pp"],
    ["PPBS", "mg/dL", "glucose_pp"],
    ["Random Blood Sugar", "mg/dL", "glucose_random"],
    ["Glycosylated Haemoglobin (HbA1c)", "%", "hba1c"],
    ["HbA1c", "%", "hba1c"],
    ["25-OH Vitamin D", "ng/mL", "vitamin_d_25oh"],
    ["Vitamin D (25 - OH)", "ng/ml", "vitamin_d_25oh"],
    ["Vitamin B12", "pg/mL", "vitamin_b12"],
    ["Cyanocobalamin", "pg/ml", "vitamin_b12"],
    ["Iron", "ug/dL", "serum_iron"],
    ["Iron", "mcg/dL", "serum_iron"],
    ["TIBC", "ug/dL", "tibc"],
    ["Serum Ferritin", "ng/mL", "ferritin"],
    ["Sodium (Na+)", "mmol/L", "sodium"],
    ["Potassium", "mEq/L", "potassium"],
    ["Cl-", "mmol/L", "chloride"],
    ["Urea", "mg/dL", "blood_urea"],
    ["Blood Urea Nitrogen (BUN)", "mg/dL", "bun"],
    ["Uric Acid", "mg/dL", "uric_acid"],
    ["Calcium, Total", "mg/dL", "calcium"],
    ["ESR", "mm/1st hr", "esr"],
    ["Reaction (pH)", "", "urine_ph"],
    ["Specific Gravity", "", "urine_specific_gravity"],
    ["Pus Cells", "/HPF", "urine_pus_cells"],
    ["Step Count", "count", "steps"],
    ["Resting Heart Rate", "bpm", "resting_heart_rate"],
    ["Body Weight", "kg", "body_weight"],
    ["Systolic", "mmHg", "bp_systolic"]
  ])("%s [%s] resolves to %s", (label, unit, expected) => {
    expect(id(label, unit)).toBe(expected);
  });

  test("case, spacing and punctuation do not matter", () => {
    expect(id("  hAeMoGlObIn   ", "g/dL")).toBe("hemoglobin");
    expect(id("TOTAL   CHOLESTEROL", "mg/dL")).toBe("total_cholesterol");
    expect(id("Total-Cholesterol", "mg/dL")).toBe("total_cholesterol");
  });

  test("leading and trailing specimen words are dropped, nothing else", () => {
    expect(id("Serum Sodium", "mmol/L")).toBe("sodium");
    expect(id("Creatinine Level", "mg/dL")).toBe("creatinine");
    expect(id("Total Bilirubin (Serum)", "mg/dL")).toBe("bilirubin_total");
    expect(id("S. Uric Acid", "mg/dL")).toBe("uric_acid");
  });

  test("hdl, ldl and total cholesterol stay distinct", () => {
    expect(id("Cholesterol", "mg/dL")).toBe("total_cholesterol");
    expect(id("Cholesterol (HDL)", "mg/dL")).toBe("hdl_cholesterol");
    expect(id("Cholesterol, LDL", "mg/dL")).toBe("ldl_cholesterol");
  });

  test("resting heart rate and plain heart rate are separate measures", () => {
    expect(id("Heart Rate", "bpm")).toBe("heart_rate");
    expect(id("Resting Heart Rate", "bpm")).toBe("resting_heart_rate");
  });

  test("fasting, post-prandial, random and unstated glucose are separate", () => {
    expect(id("Glucose", "mg/dL")).toBe("blood_glucose");
    expect(id("Glucose (Fasting)", "mg/dL")).toBe("glucose_fasting");
  });
});

describe("unrecognised, never a guess", () => {
  test.each([
    "Mystery Marker 9000",
    "",
    "   ",
    "Haemoglobinopathy screen",
    "Cholesterol Panel Interpretation",
    "Glucose (Urine) Strip Colour Chart",
    "Vitamin Z",
    "Total",
    "Hb A2 fraction"
  ])("%j is unrecognised", (label) => {
    const r = cat.resolveMeasure(label, "mg/dL");
    expect(r.status).toBe("unrecognised");
    expect(r.reason).toBe("unknown_label");
    expect(r.entry).toBeUndefined();
  });

  test("null and undefined labels are unrecognised", () => {
    expect(cat.resolveMeasure(null, "g/dL").status).toBe("unrecognised");
    expect(cat.resolveMeasure(undefined, undefined).status).toBe("unrecognised");
  });

  test("a bracket part that is not a known specimen word blocks a match", () => {
    expect(cat.resolveMeasure("Glucose (Urine)", "mg/dL")).toMatchObject({ status: "unrecognised" });
    expect(cat.resolveMeasure("Haemoglobin (Mystery)", "g/dL")).toMatchObject({ status: "unrecognised" });
  });

  test("brackets that point at different tests do not resolve", () => {
    expect(cat.resolveMeasure("Sodium (Potassium)", "mmol/L").status).toBe("unrecognised");
  });

  test("a known label with a unit the entry does not list is unrecognised", () => {
    expect(cat.resolveMeasure("Haemoglobin", "mg/dL")).toMatchObject({ status: "unrecognised", reason: "unknown_unit" });
    expect(cat.resolveMeasure("Haemoglobin", "furlongs")).toMatchObject({ status: "unrecognised", reason: "unknown_unit" });
  });

  test("a known label with no unit, where the entry needs one, asks for it", () => {
    expect(cat.resolveMeasure("Haemoglobin", "")).toMatchObject({ status: "unrecognised", reason: "unit_required", candidates: ["hemoglobin"] });
    expect(cat.resolveMeasure("Haemoglobin", null)).toMatchObject({ reason: "unit_required" });
  });

  test("a unitless entry given a unit is unrecognised", () => {
    expect(cat.resolveMeasure("A/G ratio", "mg/dL")).toMatchObject({ status: "unrecognised", reason: "unknown_unit" });
  });

  test("a label shared by a percent and an absolute count needs its unit", () => {
    expect(id("Neutrophils", "%")).toBe("neutrophils_pct");
    expect(id("Neutrophils", "/cumm")).toBe("neutrophils_abs");
    expect(id("Neutrophils", "10^3/uL")).toBe("neutrophils_abs");
    expect(id("Lymphocytes", "%")).toBe("lymphocytes_pct");
    expect(cat.resolveMeasure("Neutrophils", "")).toMatchObject({ status: "unrecognised", reason: "unit_required" });
    expect(cat.resolveMeasure("Neutrophils", "mg/dL")).toMatchObject({ status: "unrecognised", reason: "unknown_unit" });
  });

  test("unspecific labels that could be several tests are not matched", () => {
    expect(cat.resolveMeasure("Protein", "g/dL").status).toBe("unrecognised");
    expect(cat.resolveMeasure("Bilirubin", "mg/dL").status).toBe("unrecognised");
    expect(id("Albumin (Urine)", "")).toBe("urine_protein");
    expect(id("Albumin", "g/dL")).toBe("albumin");
  });
});

describe("unit variants", () => {
  test.each([
    ["gm/dl", "g/dL"],
    ["GMS/DL", "g/dL"],
    ["g %", "g/dL"],
    ["mg/dl", "mg/dL"],
    ["MG/DL", "mg/dL"],
    ["µg/dL", "ug/dL"],
    ["mcg/dL", "ug/dL"],
    ["cells/cumm", "/uL"],
    ["/cu.mm", "/uL"],
    ["10³/µL", "10^3/uL"],
    ["x10^3/uL", "10^3/uL"],
    ["×10³/µL", "10^3/uL"],
    ["thou/uL", "10^3/uL"],
    ["Lakhs/cumm", "lakh/uL"],
    ["million/cumm", "10^6/uL"],
    ["10^12/L", "10^12/L"],
    ["mm/1st hr", "mm/h"],
    ["IU/L", "U/L"],
    ["mL/min/1.73 m²", "mL/min/1.73m2"],
    ["mL/min/1.73m2", "mL/min/1.73m2"],
    ["beats/min", "bpm"],
    ["Kgs", "kg"],
    ["fL", "fL"],
    ["cu.microns", "fL"]
  ])("%s normalises to %s", (raw, symbol) => {
    expect(cat.normaliseUnit(raw)).toBe(symbol);
  });

  test("an unknown unit normalises to null", () => {
    expect(cat.normaliseUnit("parsecs")).toBeNull();
    expect(cat.normaliseUnit("")).toBeNull();
  });

  test("normaliseUnit string helper is stable", () => {
    expect(normaliseUnit(" mg / dL ")).toBe("mg/dl");
  });
});

describe("conversions", () => {
  const conv = (entry, value, unit) => cat.convertValue(entry, value, unit);

  test("canonical unit is returned unchanged", () => {
    expect(conv("hemoglobin", 13.5, "g/dL")).toBe(13.5);
    expect(conv("hemoglobin", 13.5, "gm%")).toBe(13.5);
  });

  test("glucose mmol/L to mg/dL", () => {
    expect(conv("glucose_fasting", 5.5, "mmol/L")).toBe(99.11);
  });

  test("cholesterol and triglycerides mmol/L to mg/dL", () => {
    expect(conv("total_cholesterol", 5.0, "mmol/L")).toBe(193.05);
    expect(conv("triglycerides", 1.7, "mmol/L")).toBe(150.45);
  });

  test("creatinine umol/L to mg/dL", () => {
    expect(conv("creatinine", 88.4, "umol/L")).toBeCloseTo(1.0, 3);
    expect(conv("creatinine", 88.4, "µmol/L")).toBeCloseTo(1.0, 3);
  });

  test("hemoglobin g/L to g/dL", () => {
    expect(conv("hemoglobin", 135, "g/L")).toBeCloseTo(13.5, 6);
  });

  test("platelets in lakhs and per cumm to 10^3/uL", () => {
    expect(conv("platelet_count", 2.5, "lakhs/cumm")).toBe(250);
    expect(conv("platelet_count", 250000, "/cumm")).toBe(250);
    expect(conv("platelet_count", 250, "10^9/L")).toBe(250);
  });

  test("white cells per cumm to 10^3/uL", () => {
    expect(conv("wbc_count", 7200, "cells/cumm")).toBeCloseTo(7.2, 6);
  });

  test("hematocrit as a fraction to percent", () => {
    expect(conv("hematocrit", 0.42, "L/L")).toBeCloseTo(42, 6);
  });

  test("HbA1c mmol/mol to percent (affine)", () => {
    expect(conv("hba1c", 53, "mmol/mol")).toBeCloseTo(7.0, 2);
    expect(conv("hba1c", 48, "mmol/mol")).toBeCloseTo(6.54, 2);
    expect(conv("hba1c", 6.1, "%")).toBe(6.1);
  });

  test("vitamin D nmol/L to ng/mL and B12 pmol/L to pg/mL", () => {
    expect(conv("vitamin_d_25oh", 75, "nmol/L")).toBeCloseTo(30.045, 3);
    expect(conv("vitamin_b12", 221, "pmol/L")).toBeCloseTo(299.455, 3);
  });

  test("thyroid conversions", () => {
    expect(conv("tsh", 2.4, "uIU/mL")).toBe(2.4);
    expect(conv("free_t4", 15, "pmol/L")).toBeCloseTo(1.1655, 4);
    expect(conv("total_t3", 1.2, "ng/mL")).toBe(120);
    expect(conv("total_t4", 8, "ug/dL")).toBe(8);
  });

  test("iron umol/L to ug/dL and mEq/L equals mmol/L", () => {
    expect(conv("serum_iron", 10, "umol/L")).toBe(55.87);
    expect(conv("sodium", 140, "mEq/L")).toBe(140);
  });

  test("weight lb to kg and sleep minutes to hours", () => {
    expect(conv("body_weight", 154, "lb")).toBeCloseTo(69.853, 3);
    expect(conv("sleep_duration", 450, "min")).toBeCloseTo(7.5, 6);
  });

  test("conversions come out free of float noise", () => {
    expect(conv("body_weight", 1000, "g")).toBe(1);
    expect(conv("hemoglobin", 130, "g/L")).toBe(13);
  });

  test("returns null for units the entry does not list, unknown entries and non-numbers", () => {
    expect(conv("hemoglobin", 13, "mmol/L")).toBeNull();
    expect(conv("hemoglobin", 13, "")).toBeNull();
    expect(conv("no_such_entry", 1, "g/dL")).toBeNull();
    expect(conv("hemoglobin", "13", "g/dL")).toBeNull();
    expect(conv("hemoglobin", Number.NaN, "g/dL")).toBeNull();
    expect(conv("hemoglobin", Infinity, "g/dL")).toBeNull();
  });

  test("conversions with no cited source were removed and answer unrecognised", () => {
    expect(conv("blood_urea", 5, "mmol/L")).toBeNull();
    expect(cat.resolveMeasure("Urea", "mmol/L")).toMatchObject({ status: "unrecognised", reason: "unknown_unit" });
    expect(conv("ferritin", 500, "pmol/L")).toBeNull();
    expect(cat.resolveMeasure("Ferritin", "pmol/L")).toMatchObject({ status: "unrecognised", reason: "unknown_unit" });
  });

  // Exact results for each analyte-specific factor, with the table it comes from (see catalogue.json "sources").
  test.each([
    ["creatinine", 88.4, "umol/L", 1.0, "GlobalRPH: mg/dL x 88.4 = umol/L"],
    ["creatinine", 176.8, "umol/L", 2.0, "GlobalRPH"],
    ["bun", 0.357, "mmol/L", 1.0, "GlobalRPH: mg/dL x 0.357 = mmol/L"],
    ["uric_acid", 59.48, "umol/L", 1.0, "GlobalRPH: mg/dL x 59.48 = umol/L"],
    ["bilirubin_total", 17.1, "umol/L", 1.00035, "Labcorp 0.0585"],
    ["calcium", 2.5, "mmol/L", 10, "Labcorp 4"],
    ["phosphorus", 1.0, "mmol/L", 3.1, "Labcorp 3.10"],
    ["magnesium", 1.0, "mmol/L", 2.43, "Labcorp 2.43"],
    ["magnesium", 1.0, "mEq/L", 1.215, "GlobalRPH: 1 mEq/L = 0.5 mmol/L"],
    ["free_t4", 12.87, "pmol/L", 1.000, "GlobalRPH: ng/dL x 12.87 = pmol/L"],
    ["total_t4", 12.87, "nmol/L", 1.000, "GlobalRPH: ug/dL x 12.87 = nmol/L"],
    ["free_t3", 10, "pmol/L", 6.49, "GlobalRPH 0.0154 pmol/L per pg/dL"],
    ["total_t3", 1, "nmol/L", 64.9, "Labcorp 64.9"],
    ["insulin_fasting", 6.945, "pmol/L", 1.0, "GlobalRPH: uIU/mL x 6.945 = pmol/L"],
    ["vitamin_d_25oh", 2.496, "nmol/L", 1.0, "GlobalRPH: ng/mL x 2.496 = nmol/L"],
    ["vitamin_b12", 738, "pmol/L", 1000, "GlobalRPH: pg/mL x 0.738 = pmol/L"],
    ["folate", 10, "nmol/L", 4.42, "Labcorp 0.442"],
    ["tibc", 10, "umol/L", 55.87, "Labcorp 5.587"],
    ["uibc", 10, "umol/L", 55.87, "same as TIBC"],
    ["transferrin", 2.5, "g/L", 250, "Labcorp 100"],
    ["total_protein", 70, "g/L", 7, "GlobalRPH x10"],
    ["albumin", 40, "g/L", 4, "Labcorp 0.10"],
    ["estimated_average_glucose", 7, "mmol/L", 126.14, "Labcorp 18.02"],
    ["body_weight", 100, "lb", 45.359237, "NIST: exact"],
    ["bp_systolic", 16, "kPa", 120.01, "mmHg = 133.322387415 Pa"],
    ["active_energy", 4184, "kJ", 1000.00, "NIST: 1 kcal = 4.184 kJ"]
  ])("%s %s %s -> %s (%s)", (entry, value, unit, expected) => {
    const got = conv(entry, value, unit);
    expect(got).not.toBeNull();
    expect(Math.abs(got - expected)).toBeLessThan(Math.max(0.011, Math.abs(expected) * 0.0001));
  });

  test("HbA1c matches the NGSP master equation exactly", () => {
    expect(conv("hba1c", 53, "mmol/mol")).toBe(7.00044);
    expect(conv("hba1c", 31, "mmol/mol")).toBe(4.98788);
  });

  test("every conversion states its basis, and table factors name a listed source", () => {
    for (const e of data.entries) {
      for (const c of e.conversions) {
        expect(["table", "definition"], `${e.id}:${c.unit}`).toContain(c.basis);
        expect(c.note, `${e.id}:${c.unit}`).toBeTruthy();
        if (c.basis === "table") expect(data.sources[c.ref]?.url, `${e.id}:${c.unit}`).toMatch(/^https:\/\//);
      }
    }
  });
});

describe("normaliseReading", () => {
  test("converts a Indian-lab style row into canonical terms and keeps the original", () => {
    const r = cat.normaliseReading({ label: "Platelet Count", value: "2.5", unit: "Lakhs/cumm" });
    expect(r).toMatchObject({ status: "recognised", value: 250, unit: "10^3/uL", converted: true });
    expect(r.entry.id).toBe("platelet_count");
    expect(r.original).toEqual({ label: "Platelet Count", value: "2.5", unit: "Lakhs/cumm" });
  });

  test("a value already in the canonical unit is not marked converted", () => {
    expect(cat.normaliseReading({ label: "Haemoglobin", value: 13.1, unit: "gm/dl" })).toMatchObject({ value: 13.1, unit: "g/dL", converted: false });
  });

  test("numbers with thousands separators are read", () => {
    expect(cat.normaliseReading({ label: "Steps", value: "8,432", unit: "steps" }).value).toBe(8432);
  });

  test("a non-numeric value for a numeric measure is rejected, not coerced", () => {
    expect(cat.normaliseReading({ label: "Haemoglobin", value: "Nil", unit: "g/dL" })).toMatchObject({ status: "unrecognised", reason: "invalid_value" });
    expect(cat.normaliseReading({ label: "Haemoglobin", value: "", unit: "g/dL" })).toMatchObject({ reason: "invalid_value" });
    expect(cat.normaliseReading({ label: "Haemoglobin", value: null, unit: "g/dL" })).toMatchObject({ reason: "invalid_value" });
  });

  test("unrecognised labels pass through with the original attached", () => {
    const r = cat.normaliseReading({ label: "Zorp", value: 1, unit: "mg/dL" });
    expect(r).toMatchObject({ status: "unrecognised", reason: "unknown_label", original: { label: "Zorp", value: 1, unit: "mg/dL" } });
    expect(r.value).toBeUndefined();
  });

  test("qualitative urine findings keep their text", () => {
    expect(cat.normaliseReading({ label: "Urine Protein", value: " Trace ", unit: "" })).toMatchObject({ status: "recognised", value: "Trace" });
    expect(cat.normaliseReading({ label: "Pus Cells", value: "2-4", unit: "/HPF" })).toMatchObject({ status: "recognised", value: "2-4", unit: "/HPF" });
    expect(cat.normaliseReading({ label: "Urine Protein", value: 3, unit: "" })).toMatchObject({ reason: "invalid_value" });
  });

  test("unitless ratios keep their number", () => {
    expect(cat.normaliseReading({ label: "A/G Ratio", value: 1.4, unit: null })).toMatchObject({ status: "recognised", value: 1.4, unit: null });
  });
});

describe("blood pressure pairs", () => {
  test("splits 120/80 into systolic and diastolic", () => {
    expect(parseBloodPressure("120/80")).toEqual({ bp_systolic: 120, bp_diastolic: 80 });
    expect(parseBloodPressure("BP 138 / 86 mmHg")).toEqual({ bp_systolic: 138, bp_diastolic: 86 });
  });
  test("rejects things that are not a pressure", () => {
    expect(parseBloodPressure("80/120")).toBeNull();
    expect(parseBloodPressure("12/08/2025")).toBeNull();
    expect(parseBloodPressure("no numbers")).toBeNull();
    expect(parseBloodPressure(null)).toBeNull();
  });
});
