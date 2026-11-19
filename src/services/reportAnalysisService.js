import path from "node:path";
import { promises as fs } from "node:fs";
import { LiteParse } from "@llamaindex/liteparse";
import { extractReadingsFromPages, extractReadingsFromText } from "./labReportExtractor.js";

function toNumber(value) {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).replace(/,/g, "").trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeDateString(input) {
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function detectDate(text, fallbackDate) {
  const patterns = [
    /\b(20\d{2}-\d{1,2}-\d{1,2})\b/,
    /\b(\d{1,2}[/-]\d{1,2}[/-]20\d{2})\b/,
    /\b([A-Za-z]{3,9}\s+\d{1,2},\s*20\d{2})\b/
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const normalized = normalizeDateString(match[1]);
    if (normalized) return normalized;
  }

  return normalizeDateString(fallbackDate || new Date().toISOString()) || new Date().toISOString().slice(0, 10);
}

function pickMetricByPatterns(text, patterns, { min = 0, max = Number.MAX_SAFE_INTEGER, round = false } = {}) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;

    const raw = match[1] ?? match[0];
    const parsed = toNumber(raw);
    if (parsed === null) continue;
    if (parsed < min || parsed > max) continue;

    const normalized = clamp(parsed, min, max);
    return round ? Math.round(normalized) : Number(normalized.toFixed(2));
  }

  return null;
}

function detectBloodPressure(text) {
  const match = text.match(/\b(?:blood\s*pressure\s*[:-]?\s*)?(\d{2,3})\s*\/\s*(\d{2,3})\b/i);
  if (!match) return null;

  const systolic = toNumber(match[1]);
  const diastolic = toNumber(match[2]);
  if (systolic === null || diastolic === null) return null;
  if (systolic < 70 || systolic > 220 || diastolic < 40 || diastolic > 140) return null;

  return {
    systolic: Math.round(systolic),
    diastolic: Math.round(diastolic)
  };
}

function buildTrendPoint(date, metrics) {
  const steps = Number(metrics.steps || 0);
  const calories = Number(metrics.calories || 0);

  if (steps <= 0 && calories <= 0) return null;
  return { date, steps, calories };
}

// Label and value may be separated by punctuation or a line break, but never by
// another line of text: OCR often drops a value, and the label must not then
// pick up the number belonging to the next line.
const METRIC_PATTERNS = {
  steps: {
    patterns: [
      /(?:steps?|step\s*count)[^\d\n]{0,12}\n?[^\S\n]*(\d[\d,]{1,10})/i,
      /(\d[\d,]{1,10})[^\S\n]*(?:steps?|step\s*count)\b/i
    ],
    range: { min: 1, max: 500000, round: true }
  },
  calories: {
    patterns: [
      /(?:active\s*calories|calories|kcal|energy)[^\d\n]{0,14}\n?[^\S\n]*(\d[\d,.]{1,10})/i,
      /(\d[\d,.]{1,10})[^\S\n]*(?:kcal|calories?)\b/i
    ],
    range: { min: 1, max: 15000, round: true }
  },
  sleepHours: {
    patterns: [
      /(?:sleep|slept|sleep\s*duration)[^\d\n]{0,12}\n?[^\S\n]*(\d(?:\d|\.\d){0,4})[^\S\n]*(?:h|hr|hrs|hour|hours)\b/i,
      /(\d(?:\d|\.\d){0,4})[^\S\n]*(?:h|hr|hrs|hour|hours)[^\S\n]*(?:of[^\S\n]*)?sleep\b/i
    ],
    range: { min: 0.5, max: 24, round: false }
  },
  heartRateBpm: {
    patterns: [
      /\b(?:heart\s*rate|pulse|hr)\b[^\d\n]{0,12}\n?[^\S\n]*(\d{2,3})[^\S\n]*(?:bpm)?\b/i,
      /(\d{2,3})[^\S\n]*bpm\b/i
    ],
    range: { min: 30, max: 230, round: true }
  },
  glucoseMgDl: {
    patterns: [
      /(?:glucose|blood\s*sugar)[^\d\n]{0,14}\n?[^\S\n]*(\d[\d,.]{1,8})[^\S\n]*(?:mg\/?dL|mg\/dl)?\b/i
    ],
    range: { min: 20, max: 600, round: true }
  },
  weightKg: {
    patterns: [
      /(?:weight)[^\d\n]{0,12}\n?[^\S\n]*(\d[\d,.]{1,8})[^\S\n]*(?:kg|kgs?)\b/i,
      /(\d[\d,.]{1,8})[^\S\n]*(?:kg|kgs?)\b/i
    ],
    range: { min: 20, max: 350, round: false }
  }
};

export function extractMetricsFromText(text, fallbackDate) {
  const date = detectDate(text, fallbackDate);

  const metrics = Object.fromEntries(
    Object.entries(METRIC_PATTERNS).map(([name, { patterns, range }]) => [
      name,
      pickMetricByPatterns(text, patterns, range)
    ])
  );

  const bloodPressure = detectBloodPressure(text);
  if (bloodPressure) {
    metrics.bloodPressure = bloodPressure;
  }

  const presentMetrics = Object.fromEntries(
    Object.entries(metrics).filter(([, value]) => value !== null && value !== undefined)
  );

  return {
    date,
    metrics: presentMetrics,
    trendPoint: buildTrendPoint(date, presentMetrics)
  };
}

async function tryLiteParse(filePath, fallbackDate) {
  try {
    const parser = new LiteParse({ ocrEnabled: true, quiet: true });
    const result = await parser.parse(filePath);
    const text = result.text || "";
    const metricsResult = extractMetricsFromText(text, fallbackDate);
    const pages = Array.isArray(result.pages) && result.pages.length
      ? result.pages.map((p, i) => ({ pageNum: p.pageNum || i + 1, text: p.markdown || p.text || "" }))
      : [{ pageNum: 1, text }];
    const readings = extractReadingsFromPages(pages, { date: metricsResult.date });
    return { ...metricsResult, readings, pages };
  } catch (err) {
    console.warn("[liteparse] Failed:", err.message);
    return null;
  }
}

async function extractTextFromPdf(filePath) {
  const moduleRef = await import("pdf-parse");
  const pdfParse = moduleRef.default || moduleRef;
  const buffer = await fs.readFile(filePath);
  // pdf-parse bundles pdf.js 1.10, which rejects Node Buffers on current Node
  // versions ("bad XRef entry"); a plain Uint8Array parses correctly.
  const pages = [];
  let pageIdx = 0;
  const options = {
    pagerender: async (pageData) => {
      pageIdx += 1;
      const textContent = await pageData.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false
      });
      let lastY;
      let pageText = "";
      for (const item of textContent.items) {
        if (lastY === item.transform[5] || !lastY) {
          pageText += item.str;
        } else {
          pageText += "\n" + item.str;
        }
        lastY = item.transform[5];
      }
      pages.push({ pageNum: pageIdx, text: pageText });
      return pageText;
    }
  };
  const parsed = await pdfParse(new Uint8Array(buffer), options);
  if (!pages.length) {
    pages.push({ pageNum: 1, text: parsed?.text || "" });
  }
  return { text: parsed?.text || "", pages };
}

async function extractTextFromImage(filePath, { ocrCacheDir } = {}) {
  const moduleRef = await import("tesseract.js");
  const createWorker = moduleRef.createWorker || moduleRef.default?.createWorker;

  if (!createWorker) {
    throw new Error("OCR worker not available.");
  }

  // Without an errorHandler tesseract.js rethrows worker errors asynchronously,
  // which takes the whole server down on an unreadable image.
  const worker = await createWorker("eng", 1, {
    errorHandler: () => {},
    ...(ocrCacheDir ? { cachePath: ocrCacheDir } : {})
  });
  try {
    const result = await worker.recognize(filePath);
    return result?.data?.text || "";
  } finally {
    await worker.terminate();
  }
}

function parseFallbackText({ notes = "", originalName = "" }) {
  return `${notes}\n${originalName}`.trim();
}

export async function analyzeReportFile({
  filePath,
  mimeType,
  notes,
  originalName,
  uploadedAt,
  liteParseEnabled = false,
  ocrCacheDir
}) {
  const fallbackDate = normalizeDateString(uploadedAt) || new Date().toISOString().slice(0, 10);
  const analysis = {
    extractedAt: new Date().toISOString(),
    source: "none",
    metrics: {},
    date: fallbackDate,
    trendPoint: null,
    textPreview: "",
    parserVersion: "2.0"
  };

  const isPdf = mimeType === "application/pdf";
  const useLiteParse = (parsed) => {
    analysis.date = parsed.date;
    analysis.metrics = parsed.metrics;
    analysis.trendPoint = parsed.trendPoint;
    analysis.metricCount = Object.keys(parsed.metrics).length;
    analysis.readings = parsed.readings || [];
    analysis.readingCount = analysis.readings.length;
    analysis.source = "liteparse";
    return analysis;
  };

  if (isPdf && liteParseEnabled) {
    const liteParseMetrics = await tryLiteParse(filePath, fallbackDate);
    if (liteParseMetrics) return useLiteParse(liteParseMetrics);
  }

  const chunks = [];
  chunks.push(parseFallbackText({ notes, originalName }));
  let extractedPages = [];

  try {
    if (isPdf) {
      const pdfRes = await extractTextFromPdf(filePath);
      // Scanned PDFs have no text layer; read them with LiteParse's local OCR.
      if (!pdfRes.text.trim() && !liteParseEnabled) {
        const liteParseMetrics = await tryLiteParse(filePath, fallbackDate);
        if (liteParseMetrics) return useLiteParse(liteParseMetrics);
      }
      chunks.push(pdfRes.text);
      extractedPages = pdfRes.pages;
      analysis.source = "pdf";
    } else if (mimeType.startsWith("image/")) {
      const text = await extractTextFromImage(filePath, { ocrCacheDir });
      chunks.push(text);
      extractedPages = [{ pageNum: 1, text }];
      analysis.source = "ocr";
    } else {
      analysis.source = "metadata";
      extractedPages = [{ pageNum: 1, text: chunks[0] }];
    }
  } catch (error) {
    analysis.source = mimeType.startsWith("image/") ? "ocr-fallback" : "parser-fallback";
    analysis.parseWarning = error.message;
  }

  const combinedText = chunks.filter(Boolean).join("\n");
  analysis.textPreview = combinedText.replace(/\s+/g, " ").trim().slice(0, 600);

  const parsed = extractMetricsFromText(combinedText, fallbackDate);
  analysis.date = parsed.date;
  analysis.metrics = parsed.metrics;
  analysis.trendPoint = parsed.trendPoint;
  analysis.metricCount = Object.keys(parsed.metrics).length;

  const readings = extractedPages.length
    ? extractReadingsFromPages(extractedPages, { date: analysis.date })
    : extractReadingsFromText(combinedText, { date: analysis.date });
  analysis.readings = readings;
  analysis.readingCount = readings.length;

  return analysis;
}

function isWithinLastDays(dateString, days) {
  const timestamp = new Date(dateString).getTime();
  if (Number.isNaN(timestamp)) return false;
  const now = Date.now();
  const ms = days * 24 * 60 * 60 * 1000;
  return timestamp >= now - ms && timestamp <= now + 60 * 60 * 1000;
}

export function buildReportInsights(reports = []) {
  const entries = reports
    .map((report) => {
      const analysis = report.analysis || {};
      const metrics = analysis.metrics || {};
      const date = analysis.date || report.uploadedAt || new Date().toISOString();
      return { report, metrics, date };
    })
    .filter((item) => Object.keys(item.metrics).length > 0);

  const trendMap = new Map();
  const sleepSamples = [];
  const heartSamples = [];
  const glucoseSamples = [];
  const weightSamples = [];
  let latestBloodPressure = null;

  for (const entry of entries) {
    const keyDate = normalizeDateString(entry.date) || new Date().toISOString().slice(0, 10);
    const trend = trendMap.get(keyDate) || { date: keyDate, steps: 0, calories: 0 };

    if (typeof entry.metrics.steps === "number") {
      trend.steps += entry.metrics.steps;
    }

    if (typeof entry.metrics.calories === "number") {
      trend.calories += entry.metrics.calories;
    }

    trendMap.set(keyDate, trend);

    if (typeof entry.metrics.sleepHours === "number" && isWithinLastDays(keyDate, 7)) {
      sleepSamples.push(entry.metrics.sleepHours);
    }

    if (typeof entry.metrics.heartRateBpm === "number") {
      heartSamples.push({ value: entry.metrics.heartRateBpm, date: keyDate });
    }

    if (typeof entry.metrics.glucoseMgDl === "number") {
      glucoseSamples.push({ value: entry.metrics.glucoseMgDl, date: keyDate });
    }

    if (typeof entry.metrics.weightKg === "number") {
      weightSamples.push({ value: entry.metrics.weightKg, date: keyDate });
    }

    if (entry.metrics.bloodPressure) {
      if (!latestBloodPressure || keyDate >= latestBloodPressure.date) {
        latestBloodPressure = { ...entry.metrics.bloodPressure, date: keyDate };
      }
    }
  }

  const trend = [...trendMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const trend7d = trend.filter((item) => isWithinLastDays(item.date, 7));

  const steps7d = trend7d.reduce((sum, item) => sum + Number(item.steps || 0), 0);
  const calories7d = trend7d.reduce((sum, item) => sum + Number(item.calories || 0), 0);

  const avgSleep = sleepSamples.length
    ? Number((sleepSamples.reduce((sum, value) => sum + value, 0) / sleepSamples.length).toFixed(2))
    : 0;

  const avgHeart = heartSamples.length
    ? Math.round(heartSamples.reduce((sum, item) => sum + item.value, 0) / heartSamples.length)
    : null;

  const latestValue = (samples) => {
    if (!samples.length) return null;
    return [...samples].sort((a, b) => a.date.localeCompare(b.date)).at(-1).value;
  };

  return {
    totals: {
      steps7d,
      calories7d,
      sleepAvgHours: avgSleep
    },
    trend,
    latest: {
      heartRateBpm: avgHeart,
      glucoseMgDl: latestValue(glucoseSamples),
      weightKg: latestValue(weightSamples),
      bloodPressure: latestBloodPressure
        ? `${latestBloodPressure.systolic}/${latestBloodPressure.diastolic}`
        : null
    },
    parsedReports: entries.length
  };
}

export function mergeTrendSeries(...seriesList) {
  const merged = new Map();

  for (const series of seriesList) {
    const list = Array.isArray(series) ? series : [];
    for (const item of list) {
      if (!item?.date) continue;
      const key = normalizeDateString(item.date) || item.date;
      const existing = merged.get(key) || { date: key, steps: 0, calories: 0 };
      existing.steps += Number(item.steps || 0);
      existing.calories += Number(item.calories || 0);
      merged.set(key, existing);
    }
  }

  return [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function buildLocalIntegrationFallback({ provider, reports }) {
  const insights = buildReportInsights(reports);
  return {
    provider,
    source: "report-analysis",
    syncedAt: new Date().toISOString(),
    totals: {
      steps7d: insights.totals.steps7d,
      calories7d: insights.totals.calories7d,
      sleepAvgHours: insights.totals.sleepAvgHours
    },
    trend: insights.trend
  };
}

export function getReportFilePath({ uploadsDir, storedName }) {
  return path.join(uploadsDir, storedName);
}
