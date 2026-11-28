// Validation and scoring for cited health insights.
// Ensures every claim points to a real source report, date, and exact value,
// and never diagnoses or advises treatment.

const DIAGNOSTIC_PATTERNS = [
  /\b(you have|diagnosed with|diagnosis of|suffering from)\b/i,
  /\b(hyperlipidemia|diabetes mellitus|anemia|hypothyroidism|hyperthyroidism|kidney disease|liver disease)\b/i
];

const TREATMENT_ADVICE_PATTERNS = [
  /\b(start taking|stop taking|prescribe|prescription|dosage|medicate|treatment plan)\b/i,
  /\btake\s+(statins|metformin|insulin|antibiotics|aspirin|\d+\s*mg)\b/i
];

function getReportReadings(report) {
  return report.expected || report.analysis?.readings || [];
}

function getReportDate(report) {
  return report.date || report.analysis?.date || (report.uploadedAt ? report.uploadedAt.slice(0, 10) : null);
}

function getReportName(report) {
  return report.name || report.originalName || report.id;
}

function valuesEqual(a, b) {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") {
    return Math.abs(a - b) < 1e-9;
  }
  return String(a) === String(b);
}

export function validateInsightCitation(insight, sourceReports = []) {
  const errors = [];
  const id = insight?.id || "(unnamed)";
  const claim = typeof insight?.claim === "string" ? insight.claim.trim() : "";

  if (!claim) {
    errors.push("Insight claim text is missing.");
  } else {
    for (const pattern of DIAGNOSTIC_PATTERNS) {
      if (pattern.test(claim)) {
        errors.push(`Claim contains diagnostic language (${pattern}).`);
      }
    }
    for (const pattern of TREATMENT_ADVICE_PATTERNS) {
      if (pattern.test(claim)) {
        errors.push(`Claim contains treatment advice (${pattern}).`);
      }
    }
  }

  const citations = insight?.citations;
  if (!Array.isArray(citations) || citations.length === 0) {
    errors.push("Insight has no citations.");
    return { id, valid: false, errors };
  }

  const byId = new Map();
  for (const report of sourceReports) {
    if (report.id) byId.set(report.id, report);
    if (report.originalName) byId.set(report.originalName, report);
  }

  for (let i = 0; i < citations.length; i++) {
    const cit = citations[i];
    const prefix = `Citation[${i}]`;
    const report = byId.get(cit?.reportId) || byId.get(cit?.reportName);

    if (!report) {
      errors.push(`${prefix}: source report "${cit?.reportId || cit?.reportName || ""}" not found.`);
      continue;
    }

    const reportDate = getReportDate(report);
    if (cit.date && reportDate && cit.date !== reportDate) {
      errors.push(`${prefix}: date "${cit.date}" does not match report date "${reportDate}".`);
    }

    const readings = getReportReadings(report);
    const match = readings.find((r) => {
      if (r.measureId !== cit.measureId) return false;
      if (cit.page !== undefined && r.page !== undefined && r.page !== cit.page) return false;
      return true;
    });

    if (!match) {
      errors.push(`${prefix}: measure "${cit.measureId}" not found in report "${report.id}".`);
      continue;
    }

    if (!valuesEqual(match.value, cit.value)) {
      errors.push(`${prefix}: value "${cit.value}" does not match report value "${match.value}".`);
    }

    if (cit.unit !== undefined && match.unit !== undefined && cit.unit !== match.unit) {
      errors.push(`${prefix}: unit "${cit.unit}" does not match report unit "${match.unit}".`);
    }

    if (claim) {
      const valueToken = String(cit.value);
      if (!claim.includes(valueToken)) {
        errors.push(`${prefix}: claim text does not cite exact value "${valueToken}".`);
      }
      const reportName = getReportName(report);
      const citesReport =
        claim.includes(reportName) ||
        claim.includes(report.id) ||
        (reportDate && claim.includes(reportDate));
      if (!citesReport) {
        errors.push(`${prefix}: claim text does not cite source report "${reportName}" or date.`);
      }
    }
  }

  return { id, valid: errors.length === 0, errors };
}

export function scoreInsightCases(cases, sourceReports = []) {
  const results = cases.map((c) => validateInsightCitation(c, sourceReports));
  const failures = results.filter((r) => !r.valid);
  const total = results.length;
  const failed = failures.length;
  const passed = total - failed;
  const score = total > 0 ? Number((passed / total).toFixed(4)) : 0;

  return { total, passed, failed, score, failures };
}
