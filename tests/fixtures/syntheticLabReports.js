// Generator and ground truth for synthetic lab reports across 10 common panels.
// Used for extraction pipeline verification.

export function buildPdfBuffer(pagesLines) {
  let out = "%PDF-1.4\n";
  const offsets = [];

  function addObj(str) {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += str + "\n";
  }

  const numPages = pagesLines.length;
  addObj(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj`);

  const kids = [];
  for (let i = 0; i < numPages; i++) {
    kids.push(`${3 + i * 2} 0 R`);
  }
  addObj(`2 0 obj\n<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${numPages} >>\nendobj`);

  const fontObjNum = 2 + numPages * 2 + 1;

  for (let p = 0; p < numPages; p++) {
    const pageObjNum = 3 + p * 2;
    const contentObjNum = pageObjNum + 1;
    addObj(`${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentObjNum} 0 R /Resources << /Font << /F1 ${fontObjNum} 0 R >> >> >>\nendobj`);

    const lines = pagesLines[p];
    let stream = "";
    lines.forEach((l, idx) => {
      const y = 740 - idx * 16;
      stream += `BT /F1 10 Tf 45 ${y} Td (${l.replace(/[()\\]/g, "\\$&")}) Tj ET\n`;
    });
    const streamLen = Buffer.byteLength(stream, "latin1");
    addObj(`${contentObjNum} 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}endstream\nendobj`);
  }

  addObj(`${fontObjNum} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj`);

  const xrefOffset = Buffer.byteLength(out, "latin1");
  const totalObjs = fontObjNum + 1;
  out += `xref\n0 ${totalObjs}\n0000000000 65535 f \n`;
  for (let i = 1; i < totalObjs; i++) {
    out += String(offsets[i - 1]).padStart(10, "0") + " 00000 n \n";
  }
  out += `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

export const SYNTHETIC_REPORTS = [
  // 1. Complete Blood Count (CBC)
  {
    id: "cbc-panel",
    name: "Complete Blood Count",
    date: "2026-10-10",
    pages: [
      [
        "METROPOLITAN CLINICAL LABORATORIES",
        "PATIENT: Synthetic Subject 01    DOB: 1985-04-12    DATE: 2026-10-10",
        "INVESTIGATION: COMPLETE BLOOD COUNT (CBC)",
        "TEST NAME                       RESULT    UNIT        REFERENCE INTERVAL",
        "Hemoglobin                      14.2      g/dL        13.0 - 17.0",
        "RBC Count                       4.80      10^6/uL     4.50 - 5.50",
        "WBC Count                       6800      /uL         4000 - 11000",
        "Platelet Count                  240       10^3/uL     150 - 450",
        "Hematocrit                      42.5      %           38.0 - 50.0",
        "MCV                             88.5      fL          80.0 - 100.0",
        "MCH                             29.5      pg          27.0 - 33.0",
        "MCHC                            33.4      g/dL        32.0 - 36.0",
        "RDW                             13.2      %           11.5 - 14.5",
        "Neutrophils                     62        %           40 - 75",
        "Lymphocytes                     28        %           20 - 45",
        "Monocytes                       6         %           2 - 10",
        "Comments: Normal cell morphology noted."
      ]
    ],
    expected: [
      { measureId: "hemoglobin", value: 14.2, unit: "g/dL", range: { low: 13.0, high: 17.0 }, page: 1 },
      { measureId: "rbc_count", value: 4.80, unit: "10^6/uL", range: { low: 4.50, high: 5.50 }, page: 1 },
      { measureId: "wbc_count", value: 6.8, unit: "10^3/uL", range: { low: 4000, high: 11000 }, page: 1 },
      { measureId: "platelet_count", value: 240, unit: "10^3/uL", range: { low: 150, high: 450 }, page: 1 },
      { measureId: "hematocrit", value: 42.5, unit: "%", range: { low: 38.0, high: 50.0 }, page: 1 },
      { measureId: "mcv", value: 88.5, unit: "fL", range: { low: 80.0, high: 100.0 }, page: 1 },
      { measureId: "mch", value: 29.5, unit: "pg", range: { low: 27.0, high: 33.0 }, page: 1 },
      { measureId: "mchc", value: 33.4, unit: "g/dL", range: { low: 32.0, high: 36.0 }, page: 1 },
      { measureId: "rdw_cv", value: 13.2, unit: "%", range: { low: 11.5, high: 14.5 }, page: 1 },
      { measureId: "neutrophils_pct", value: 62, unit: "%", range: { low: 40, high: 75 }, page: 1 },
      { measureId: "lymphocytes_pct", value: 28, unit: "%", range: { low: 20, high: 45 }, page: 1 },
      { measureId: "monocytes_pct", value: 6, unit: "%", range: { low: 2, high: 10 }, page: 1 }
    ]
  },

  // 2. Lipid Panel
  {
    id: "lipid-panel",
    name: "Lipid Profile",
    date: "2026-10-12",
    pages: [
      [
        "APEX DIAGNOSTICS - REPORT",
        "PATIENT: Synthetic Subject 02    DATE: 2026-10-12",
        "PANEL: LIPID PROFILE (FASTING)",
        "PARAMETER                       VALUE     UNIT        DESIRABLE RANGE",
        "Total Cholesterol               195       mg/dL       < 200",
        "Triglycerides                   135       mg/dL       < 150",
        "HDL Cholesterol                 52        mg/dL       > 40",
        "LDL Cholesterol                 116       mg/dL       < 100    HIGH",
        "VLDL Cholesterol                27        mg/dL       5 - 30",
        "Non-HDL Cholesterol             143       mg/dL       < 130",
        "Specimen: Fasting 12 hrs."
      ]
    ],
    expected: [
      { measureId: "total_cholesterol", value: 195, unit: "mg/dL", range: { low: null, high: 200 }, page: 1 },
      { measureId: "triglycerides", value: 135, unit: "mg/dL", range: { low: null, high: 150 }, page: 1 },
      { measureId: "hdl_cholesterol", value: 52, unit: "mg/dL", range: { low: 40, high: null }, page: 1 },
      { measureId: "ldl_cholesterol", value: 116, unit: "mg/dL", range: { low: null, high: 100 }, page: 1 },
      { measureId: "vldl_cholesterol", value: 27, unit: "mg/dL", range: { low: 5, high: 30 }, page: 1 },
      { measureId: "non_hdl_cholesterol", value: 143, unit: "mg/dL", range: { low: null, high: 130 }, page: 1 }
    ]
  },

  // 3. Glucose & Glycated Hemoglobin
  {
    id: "glucose-panel",
    name: "Glucose & Diabetes Evaluation",
    date: "2026-10-14",
    pages: [
      [
        "CITY HEALTH PATHOLOGY",
        "PATIENT ID: CB-9921    DATE: 2026-10-14",
        "DIABETIC MONITORING REPORT",
        "TEST                            RESULT    UNIT        REFERENCE RANGE",
        "Fasting Blood Sugar             94        mg/dL       70 - 99",
        "Post Prandial Blood Glucose     132       mg/dL       70 - 140",
        "HbA1c                           5.5       %           < 5.7",
        "Average Glucose                 111       mg/dL       90 - 120"
      ]
    ],
    expected: [
      { measureId: "glucose_fasting", value: 94, unit: "mg/dL", range: { low: 70, high: 99 }, page: 1 },
      { measureId: "glucose_pp", value: 132, unit: "mg/dL", range: { low: 70, high: 140 }, page: 1 },
      { measureId: "hba1c", value: 5.5, unit: "%", range: { low: null, high: 5.7 }, page: 1 },
      { measureId: "estimated_average_glucose", value: 111, unit: "mg/dL", range: { low: 90, high: 120 }, page: 1 }
    ]
  },

  // 4. Comprehensive Liver Function Test (LFT)
  {
    id: "liver-panel",
    name: "Liver Function Test",
    date: "2026-10-16",
    pages: [
      [
        "HEALTHCARE LAB SERVICES",
        "COLLECTION DATE: 2026-10-16",
        "INVESTIGATION: LIVER FUNCTION TEST",
        "TEST NAME                       VALUE     UNIT        BIOLOGICAL REF INTERVAL",
        "Bilirubin Total                 0.85      mg/dL       0.2 - 1.2",
        "Bilirubin Direct                0.22      mg/dL       0.0 - 0.3",
        "Bilirubin Indirect              0.63      mg/dL       0.2 - 0.9",
        "SGOT                            26        U/L         10 - 40",
        "SGPT                            31        U/L         7 - 56",
        "Alkaline Phosphatase            82        U/L         44 - 147",
        "Total Protein                   7.2       g/dL        6.0 - 8.3",
        "Albumin                         4.5       g/dL        3.5 - 5.2",
        "Globulin                        2.7       g/dL        2.0 - 3.5"
      ]
    ],
    expected: [
      { measureId: "bilirubin_total", value: 0.85, unit: "mg/dL", range: { low: 0.2, high: 1.2 }, page: 1 },
      { measureId: "bilirubin_direct", value: 0.22, unit: "mg/dL", range: { low: 0.0, high: 0.3 }, page: 1 },
      { measureId: "bilirubin_indirect", value: 0.63, unit: "mg/dL", range: { low: 0.2, high: 0.9 }, page: 1 },
      { measureId: "ast", value: 26, unit: "U/L", range: { low: 10, high: 40 }, page: 1 },
      { measureId: "alt", value: 31, unit: "U/L", range: { low: 7, high: 56 }, page: 1 },
      { measureId: "alp", value: 82, unit: "U/L", range: { low: 44, high: 147 }, page: 1 },
      { measureId: "total_protein", value: 7.2, unit: "g/dL", range: { low: 6.0, high: 8.3 }, page: 1 },
      { measureId: "albumin", value: 4.5, unit: "g/dL", range: { low: 3.5, high: 5.2 }, page: 1 },
      { measureId: "globulin", value: 2.7, unit: "g/dL", range: { low: 2.0, high: 3.5 }, page: 1 }
    ]
  },

  // 5. Renal Function Panel
  {
    id: "kidney-panel",
    name: "Renal Function Panel",
    date: "2026-10-18",
    pages: [
      [
        "PRIME CARE DIAGNOSTIC CLINIC",
        "DATE: 2026-10-18",
        "RENAL PROFILE / KIDNEY FUNCTION",
        "PARAMETER                       RESULT    UNIT            REFERENCE RANGE",
        "Blood Urea Nitrogen             15        mg/dL           7 - 20",
        "Serum Creatinine                0.92      mg/dL           0.70 - 1.30",
        "Uric Acid                       5.4       mg/dL           3.5 - 7.2",
        "BUN / Creatinine Ratio          16.3                      10 - 20",
        "eGFR                            98        mL/min/1.73m2   > 60"
      ]
    ],
    expected: [
      { measureId: "bun", value: 15, unit: "mg/dL", range: { low: 7, high: 20 }, page: 1 },
      { measureId: "creatinine", value: 0.92, unit: "mg/dL", range: { low: 0.70, high: 1.30 }, page: 1 },
      { measureId: "uric_acid", value: 5.4, unit: "mg/dL", range: { low: 3.5, high: 7.2 }, page: 1 },
      { measureId: "bun_creatinine_ratio", value: 16.3, unit: null, range: { low: 10, high: 20 }, page: 1 },
      { measureId: "egfr", value: 98, unit: "mL/min/1.73m2", range: { low: 60, high: null }, page: 1 }
    ]
  },

  // 6. Thyroid Function Panel
  {
    id: "thyroid-panel",
    name: "Thyroid Function Panel",
    date: "2026-10-20",
    pages: [
      [
        "ENDOCRINE SPECIALTY LAB",
        "DATE: 2026-10-20",
        "THYROID PROFILE",
        "TEST NAME                       VALUE     UNIT        NORMAL RANGE",
        "TSH                             2.10      uIU/mL      0.40 - 4.20",
        "Total T3                        115       ng/dL       80 - 200",
        "Total T4                        8.2       ug/dL       4.5 - 12.0",
        "Free T3                         3.1       pg/mL       2.0 - 4.4",
        "Free T4                         1.25      ng/dL       0.8 - 1.8"
      ]
    ],
    expected: [
      { measureId: "tsh", value: 2.10, unit: "mIU/L", range: { low: 0.40, high: 4.20 }, page: 1 },
      { measureId: "total_t3", value: 115, unit: "ng/dL", range: { low: 80, high: 200 }, page: 1 },
      { measureId: "total_t4", value: 8.2, unit: "ug/dL", range: { low: 4.5, high: 12.0 }, page: 1 },
      { measureId: "free_t3", value: 3.1, unit: "pg/mL", range: { low: 2.0, high: 4.4 }, page: 1 },
      { measureId: "free_t4", value: 1.25, unit: "ng/dL", range: { low: 0.8, high: 1.8 }, page: 1 }
    ]
  },

  // 7. Serum Electrolytes Panel
  {
    id: "electrolytes-panel",
    name: "Serum Electrolytes",
    date: "2026-10-22",
    pages: [
      [
        "METABOLIC TESTING CENTER",
        "DATE: 2026-10-22",
        "ELECTROLYTES & MINERALS",
        "ANALYTE                         CONC      UNIT        REFERENCE RANGE",
        "Sodium                          141       mmol/L      136 - 145",
        "Potassium                       4.3       mmol/L      3.5 - 5.1",
        "Chloride                        102       mmol/L      98 - 107",
        "Bicarbonate                     25        mmol/L      22 - 29",
        "Calcium                         9.5       mg/dL       8.5 - 10.5",
        "Magnesium                       2.1       mg/dL       1.7 - 2.4"
      ]
    ],
    expected: [
      { measureId: "sodium", value: 141, unit: "mmol/L", range: { low: 136, high: 145 }, page: 1 },
      { measureId: "potassium", value: 4.3, unit: "mmol/L", range: { low: 3.5, high: 5.1 }, page: 1 },
      { measureId: "chloride", value: 102, unit: "mmol/L", range: { low: 98, high: 107 }, page: 1 },
      { measureId: "bicarbonate", value: 25, unit: "mmol/L", range: { low: 22, high: 29 }, page: 1 },
      { measureId: "calcium", value: 9.5, unit: "mg/dL", range: { low: 8.5, high: 10.5 }, page: 1 },
      { measureId: "magnesium", value: 2.1, unit: "mg/dL", range: { low: 1.7, high: 2.4 }, page: 1 }
    ]
  },

  // 8. Vitamins & Iron Profile
  {
    id: "vitamins-iron-panel",
    name: "Vitamins and Iron Profile",
    date: "2026-10-24",
    pages: [
      [
        "NUTRITION & HEMATOLOGY LAB",
        "DATE: 2026-10-24",
        "MICRONUTRIENTS EVALUATION",
        "PARAMETER                       RESULT    UNIT        REFERENCE RANGE",
        "Vitamin D (25-OH)               34.5      ng/mL       30.0 - 100.0",
        "Vitamin B12                     480       pg/mL       200 - 900",
        "Serum Iron                      95        ug/dL       60 - 170",
        "Total Iron Binding Capacity     320       ug/dL       240 - 450",
        "Ferritin                        115       ng/mL       20 - 250",
        "Transferrin Saturation          29.7      %           20 - 50"
      ]
    ],
    expected: [
      { measureId: "vitamin_d_25oh", value: 34.5, unit: "ng/mL", range: { low: 30.0, high: 100.0 }, page: 1 },
      { measureId: "vitamin_b12", value: 480, unit: "pg/mL", range: { low: 200, high: 900 }, page: 1 },
      { measureId: "serum_iron", value: 95, unit: "ug/dL", range: { low: 60, high: 170 }, page: 1 },
      { measureId: "tibc", value: 320, unit: "ug/dL", range: { low: 240, high: 450 }, page: 1 },
      { measureId: "ferritin", value: 115, unit: "ng/mL", range: { low: 20, high: 250 }, page: 1 },
      { measureId: "transferrin_saturation", value: 29.7, unit: "%", range: { low: 20, high: 50 }, page: 1 }
    ]
  },

  // 9. Multi-page Comprehensive Health Check (2 pages)
  {
    id: "multipage-panel",
    name: "Executive Health Check",
    date: "2026-10-26",
    pages: [
      // Page 1: Hematology
      [
        "EXECUTIVE HEALTH CHECK - PAGE 1 OF 2",
        "PATIENT: Synthetic Subject 09    DATE: 2026-10-26",
        "SECTION: HEMATOLOGY",
        "TEST NAME                       RESULT    UNIT        REFERENCE INTERVAL",
        "Hemoglobin                      14.8      g/dL        13.0 - 17.0",
        "WBC Count                       7200      /uL         4000 - 11000",
        "Platelet Count                  230       10^3/uL     150 - 450",
        "Hematocrit                      44.0      %           38.0 - 50.0",
        "MCV                             89.0      fL          80.0 - 100.0",
        "MCH                             30.0      pg          27.0 - 33.0",
        "MCHC                            33.6      g/dL        32.0 - 36.0"
      ],
      // Page 2: Biochemistry
      [
        "EXECUTIVE HEALTH CHECK - PAGE 2 OF 2",
        "PATIENT: Synthetic Subject 09    DATE: 2026-10-26",
        "SECTION: BIOCHEMISTRY & RENAL",
        "TEST NAME                       RESULT    UNIT        REFERENCE INTERVAL",
        "Total Cholesterol               188       mg/dL       < 200",
        "Triglycerides                   128       mg/dL       < 150",
        "HDL Cholesterol                 55        mg/dL       > 40",
        "LDL Cholesterol                 107       mg/dL       < 100",
        "Bilirubin Total                 0.75      mg/dL       0.2 - 1.2",
        "SGPT                            28        U/L         7 - 56",
        "Serum Creatinine                0.88      mg/dL       0.70 - 1.30"
      ]
    ],
    expected: [
      // Page 1
      { measureId: "hemoglobin", value: 14.8, unit: "g/dL", range: { low: 13.0, high: 17.0 }, page: 1 },
      { measureId: "wbc_count", value: 7.2, unit: "10^3/uL", range: { low: 4000, high: 11000 }, page: 1 },
      { measureId: "platelet_count", value: 230, unit: "10^3/uL", range: { low: 150, high: 450 }, page: 1 },
      { measureId: "hematocrit", value: 44.0, unit: "%", range: { low: 38.0, high: 50.0 }, page: 1 },
      { measureId: "mcv", value: 89.0, unit: "fL", range: { low: 80.0, high: 100.0 }, page: 1 },
      { measureId: "mch", value: 30.0, unit: "pg", range: { low: 27.0, high: 33.0 }, page: 1 },
      { measureId: "mchc", value: 33.6, unit: "g/dL", range: { low: 32.0, high: 36.0 }, page: 1 },
      // Page 2
      { measureId: "total_cholesterol", value: 188, unit: "mg/dL", range: { low: null, high: 200 }, page: 2 },
      { measureId: "triglycerides", value: 128, unit: "mg/dL", range: { low: null, high: 150 }, page: 2 },
      { measureId: "hdl_cholesterol", value: 55, unit: "mg/dL", range: { low: 40, high: null }, page: 2 },
      { measureId: "ldl_cholesterol", value: 107, unit: "mg/dL", range: { low: null, high: 100 }, page: 2 },
      { measureId: "bilirubin_total", value: 0.75, unit: "mg/dL", range: { low: 0.2, high: 1.2 }, page: 2 },
      { measureId: "alt", value: 28, unit: "U/L", range: { low: 7, high: 56 }, page: 2 },
      { measureId: "creatinine", value: 0.88, unit: "mg/dL", range: { low: 0.70, high: 1.30 }, page: 2 }
    ]
  },

  // 10. Routine Urinalysis
  {
    id: "urine-panel",
    name: "Urinalysis Routine",
    date: "2026-10-28",
    pages: [
      [
        "CLINICAL MICROSCOPY LABORATORY",
        "SAMPLE DATE: 2026-10-28",
        "URINALYSIS ROUTINE REPORT",
        "EXAMINATION                     RESULT    UNIT        REFERENCE RANGE",
        "Specific Gravity                1.018                 1.005 - 1.030",
        "Urine pH                        6.0                   4.5 - 8.0",
        "Urine Pus Cells                 1-2       /HPF        0 - 5",
        "Urine RBC                       0-1       /HPF        0 - 2"
      ]
    ],
    expected: [
      { measureId: "urine_specific_gravity", value: 1.018, unit: null, range: { low: 1.005, high: 1.030 }, page: 1 },
      { measureId: "urine_ph", value: 6.0, unit: null, range: { low: 4.5, high: 8.0 }, page: 1 },
      { measureId: "urine_pus_cells", value: "1-2", unit: "/HPF", range: { low: 0, high: 5 }, page: 1 },
      { measureId: "urine_rbc", value: "0-1", unit: "/HPF", range: { low: 0, high: 2 }, page: 1 }
    ]
  }
];
