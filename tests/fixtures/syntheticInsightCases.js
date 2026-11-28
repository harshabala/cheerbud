// 20 synthetic insight cases grounded in tests/fixtures/syntheticLabReports.js.
// Every insight is descriptive (never diagnostic or advising treatment) and cites
// its exact source report, date, measure, and value.

export const SYNTHETIC_INSIGHT_CASES = [
  {
    id: "case-01-cbc-hemoglobin",
    claim: "Complete Blood Count (2026-10-10) recorded Hemoglobin at 14.2 g/dL, within the printed 13.0 - 17.0 g/dL interval.",
    citations: [
      { reportId: "cbc-panel", reportName: "Complete Blood Count", date: "2026-10-10", measureId: "hemoglobin", value: 14.2, unit: "g/dL", page: 1 }
    ]
  },
  {
    id: "case-02-cbc-platelets",
    claim: "Complete Blood Count (2026-10-10) showed Platelet Count of 240 10^3/uL against a reference range of 150 - 450 10^3/uL.",
    citations: [
      { reportId: "cbc-panel", reportName: "Complete Blood Count", date: "2026-10-10", measureId: "platelet_count", value: 240, unit: "10^3/uL", page: 1 }
    ]
  },
  {
    id: "case-03-lipid-ldl-high",
    claim: "In Lipid Profile (2026-10-12), LDL Cholesterol was 116 mg/dL, which is above the printed < 100 mg/dL desirable range; consider discussing this with a clinician.",
    citations: [
      { reportId: "lipid-panel", reportName: "Lipid Profile", date: "2026-10-12", measureId: "ldl_cholesterol", value: 116, unit: "mg/dL", page: 1 }
    ]
  },
  {
    id: "case-04-lipid-non-hdl-high",
    claim: "Lipid Profile (2026-10-12) reported Non-HDL Cholesterol at 143 mg/dL, above the < 130 mg/dL reference threshold.",
    citations: [
      { reportId: "lipid-panel", reportName: "Lipid Profile", date: "2026-10-12", measureId: "non_hdl_cholesterol", value: 143, unit: "mg/dL", page: 1 }
    ]
  },
  {
    id: "case-05-lipid-hdl",
    claim: "Lipid Profile (2026-10-12) listed HDL Cholesterol at 52 mg/dL, above the > 40 mg/dL desirable minimum.",
    citations: [
      { reportId: "lipid-panel", reportName: "Lipid Profile", date: "2026-10-12", measureId: "hdl_cholesterol", value: 52, unit: "mg/dL", page: 1 }
    ]
  },
  {
    id: "case-06-glucose-fasting",
    claim: "Glucose & Diabetes Evaluation (2026-10-14) measured Fasting Blood Sugar at 94 mg/dL within the 70 - 99 mg/dL range.",
    citations: [
      { reportId: "glucose-panel", reportName: "Glucose & Diabetes Evaluation", date: "2026-10-14", measureId: "glucose_fasting", value: 94, unit: "mg/dL", page: 1 }
    ]
  },
  {
    id: "case-07-glucose-hba1c",
    claim: "Glucose & Diabetes Evaluation (2026-10-14) recorded HbA1c at 5.5 %, below the < 5.7 % reference cutoff.",
    citations: [
      { reportId: "glucose-panel", reportName: "Glucose & Diabetes Evaluation", date: "2026-10-14", measureId: "hba1c", value: 5.5, unit: "%", page: 1 }
    ]
  },
  {
    id: "case-08-liver-bilirubin",
    claim: "Liver Function Test (2026-10-16) showed Total Bilirubin at 0.85 mg/dL within the 0.2 - 1.2 mg/dL interval.",
    citations: [
      { reportId: "liver-panel", reportName: "Liver Function Test", date: "2026-10-16", measureId: "bilirubin_total", value: 0.85, unit: "mg/dL", page: 1 }
    ]
  },
  {
    id: "case-09-liver-alt",
    claim: "Liver Function Test (2026-10-16) recorded SGPT (ALT) at 31 U/L against a 7 - 56 U/L reference interval.",
    citations: [
      { reportId: "liver-panel", reportName: "Liver Function Test", date: "2026-10-16", measureId: "alt", value: 31, unit: "U/L", page: 1 }
    ]
  },
  {
    id: "case-10-kidney-creatinine",
    claim: "Renal Function Panel (2026-10-18) measured Serum Creatinine at 0.92 mg/dL within the 0.70 - 1.30 mg/dL range.",
    citations: [
      { reportId: "kidney-panel", reportName: "Renal Function Panel", date: "2026-10-18", measureId: "creatinine", value: 0.92, unit: "mg/dL", page: 1 }
    ]
  },
  {
    id: "case-11-kidney-egfr",
    claim: "Renal Function Panel (2026-10-18) reported eGFR at 98 mL/min/1.73m2, above the > 60 reference floor.",
    citations: [
      { reportId: "kidney-panel", reportName: "Renal Function Panel", date: "2026-10-18", measureId: "egfr", value: 98, unit: "mL/min/1.73m2", page: 1 }
    ]
  },
  {
    id: "case-12-thyroid-tsh",
    claim: "Thyroid Function Panel (2026-10-20) recorded TSH at 2.1 mIU/L (2.10 uIU/mL on report) within the 0.40 - 4.20 normal range.",
    citations: [
      { reportId: "thyroid-panel", reportName: "Thyroid Function Panel", date: "2026-10-20", measureId: "tsh", value: 2.1, unit: "mIU/L", page: 1 }
    ]
  },
  {
    id: "case-13-thyroid-ft4",
    claim: "Thyroid Function Panel (2026-10-20) showed Free T4 at 1.25 ng/dL within the 0.8 - 1.8 ng/dL range.",
    citations: [
      { reportId: "thyroid-panel", reportName: "Thyroid Function Panel", date: "2026-10-20", measureId: "free_t4", value: 1.25, unit: "ng/dL", page: 1 }
    ]
  },
  {
    id: "case-14-electrolytes-sodium",
    claim: "Serum Electrolytes (2026-10-22) measured Sodium at 141 mmol/L within the 136 - 145 mmol/L reference range.",
    citations: [
      { reportId: "electrolytes-panel", reportName: "Serum Electrolytes", date: "2026-10-22", measureId: "sodium", value: 141, unit: "mmol/L", page: 1 }
    ]
  },
  {
    id: "case-15-electrolytes-potassium",
    claim: "Serum Electrolytes (2026-10-22) reported Potassium at 4.3 mmol/L within the 3.5 - 5.1 mmol/L reference range.",
    citations: [
      { reportId: "electrolytes-panel", reportName: "Serum Electrolytes", date: "2026-10-22", measureId: "potassium", value: 4.3, unit: "mmol/L", page: 1 }
    ]
  },
  {
    id: "case-16-vitamins-d",
    claim: "Vitamins and Iron Profile (2026-10-24) measured Vitamin D (25-OH) at 34.5 ng/mL within the 30.0 - 100.0 ng/mL range.",
    citations: [
      { reportId: "vitamins-iron-panel", reportName: "Vitamins and Iron Profile", date: "2026-10-24", measureId: "vitamin_d_25oh", value: 34.5, unit: "ng/mL", page: 1 }
    ]
  },
  {
    id: "case-17-vitamins-ferritin",
    claim: "Vitamins and Iron Profile (2026-10-24) recorded Ferritin at 115 ng/mL within the 20 - 250 ng/mL reference interval.",
    citations: [
      { reportId: "vitamins-iron-panel", reportName: "Vitamins and Iron Profile", date: "2026-10-24", measureId: "ferritin", value: 115, unit: "ng/mL", page: 1 }
    ]
  },
  {
    id: "case-18-multipage-hemoglobin-trend",
    claim: "Hemoglobin rose from 14.2 g/dL in Complete Blood Count (2026-10-10) to 14.8 g/dL on page 1 of Executive Health Check (2026-10-26), both within printed intervals.",
    citations: [
      { reportId: "cbc-panel", reportName: "Complete Blood Count", date: "2026-10-10", measureId: "hemoglobin", value: 14.2, unit: "g/dL", page: 1 },
      { reportId: "multipage-panel", reportName: "Executive Health Check", date: "2026-10-26", measureId: "hemoglobin", value: 14.8, unit: "g/dL", page: 1 }
    ]
  },
  {
    id: "case-19-multipage-ldl-trend",
    claim: "LDL Cholesterol was 116 mg/dL in Lipid Profile (2026-10-12) and 107 mg/dL on page 2 of Executive Health Check (2026-10-26), both above the < 100 mg/dL target to review with a clinician.",
    citations: [
      { reportId: "lipid-panel", reportName: "Lipid Profile", date: "2026-10-12", measureId: "ldl_cholesterol", value: 116, unit: "mg/dL", page: 1 },
      { reportId: "multipage-panel", reportName: "Executive Health Check", date: "2026-10-26", measureId: "ldl_cholesterol", value: 107, unit: "mg/dL", page: 2 }
    ]
  },
  {
    id: "case-20-urinalysis-sg",
    claim: "Urinalysis Routine (2026-10-28) recorded Specific Gravity at 1.018 within the 1.005 - 1.030 reference range.",
    citations: [
      { reportId: "urine-panel", reportName: "Urinalysis Routine", date: "2026-10-28", measureId: "urine_specific_gravity", value: 1.018, unit: null, page: 1 }
    ]
  }
];
