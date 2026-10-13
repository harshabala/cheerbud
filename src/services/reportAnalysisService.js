import path from "node:path";
import os from "node:os";
import { promises as fs } from "node:fs";
import { LiteParse } from "@llamaindex/liteparse";
import { logger } from "../lib/logger.js";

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

function extractMetricsFromText(text, fallbackDate) {
  const date = detectDate(text, fallbackDate);

  const metrics = {
    steps: pickMetricByPatterns(text, [
      /(?:steps?|step\s*count)\D{0,12}(\d[\d,]{1,10})/i,
      /(\d[\d,]{1,10})\s*(?:steps?|step\s*count)\b/i
    ], { min: 1, max: 500000, round: true }),
    calories: pickMetricByPatterns(text, [
      /(?:active\s*calories|calories|kcal|energy)\D{0,14}(\d[\d,.]{1,10})/i,
      /(\d[\d,.]{1,10})\s*(?:kcal|calories?)\b/i
    ], { min: 1, max: 15000, round: true }),
    sleepHours: pickMetricByPatterns(text, [
      /(?:sleep|slept|sleep\s*duration)\D{0,12}(\d(?:\d|\.\d){0,4})\s*(?:h|hr|hrs|hour|hours)\b/i,
      /(\d(?:\d|\.\d){0,4})\s*(?:h|hr|hrs|hour|hours)\s*(?:of\s*)?sleep\b/i
    ], { min: 0.5, max: 24, round: false }),
    heartRateBpm: pickMetricByPatterns(text, [
      /(?:heart\s*rate|pulse|hr)\D{0,12}(\d{2,3})\s*(?:bpm)?\b/i,
      /(\d{2,3})\s*bpm\b/i
    ], { min: 30, max: 230, round: true }),
    glucoseMgDl: pickMetricByPatterns(text, [
      /(?:glucose|blood\s*sugar)\D{0,14}(\d[\d,.]{1,8})\s*(?:mg\/?dL|mg\/dl)?\b/i
    ], { min: 20, max: 600, round: true }),
    weightKg: pickMetricByPatterns(text, [
      /(?:weight)\D{0,12}(\d[\d,.]{1,8})\s*(?:kg|kgs?)\b/i,
      /(\d[\d,.]{1,8})\s*(?:kg|kgs?)\b/i
    ], { min: 20, max: 350, round: false })
  };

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

function extractMetricsFromLiteParseText(text, result) {
  const date = detectDate(text, new Date().toISOString());

  const metrics = {
    steps: pickMetricByPatterns(text, [
      /(?:steps?|step\s*count)\D{0,12}(\d[\d,]{1,10})/i,
      /(\d[\d,]{1,10})\s*(?:steps?|step\s*count)\b/i
    ], { min: 1, max: 500000, round: true }),
    calories: pickMetricByPatterns(text, [
      /(?:active\s*calories|calories|kcal|energy)\D{0,14}(\d[\d,.]{1,10})/i,
      /(\d[\d,.]{1,10})\s*(?:kcal|calories?)\b/i
    ], { min: 1, max: 15000, round: true }),
    sleepHours: pickMetricByPatterns(text, [
      /(?:sleep|slept|sleep\s*duration)\D{0,12}(\d(?:\d|\.\d){0,4})\s*(?:h|hr|hrs|hour|hours)\b/i,
      /(\d(?:\d|\.\d){0,4})\s*(?:h|hr|hrs|hour|hours)\s*(?:of\s*)?sleep\b/i
    ], { min: 0.5, max: 24, round: false }),
    heartRateBpm: pickMetricByPatterns(text, [
      /(?:heart\s*rate|pulse|hr)\D{0,12}(\d{2,3})\s*(?:bpm)?\b/i,
      /(\d{2,3})\s*bpm\b/i
    ], { min: 30, max: 230, round: true }),
    glucoseMgDl: pickMetricByPatterns(text, [
      /(?:glucose|blood\s*sugar)\D{0,14}(\d[\d,.]{1,8})\s*(?:mg\/?dL|mg\/dl)?\b/i
    ], { min: 20, max: 600, round: true }),
    weightKg: pickMetricByPatterns(text, [
      /(?:weight)\D{0,12}(\d[\d,.]{1,8})\s*(?:kg|kgs?)\b/i,
      /(\d[\d,.]{1,8})\s*(?:kg|kgs?)\b/i
    ], { min: 20, max: 350, round: false })
  };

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

async function tryLiteParse(filePath, mimeType, { liteParseEnabled } = {}) {
  if (mimeType !== "application/pdf") return null;
  if (!liteParseEnabled) return null;

  try {
    const parser = new LiteParse({ ocrEnabled: true });
    const result = await parser.parse(filePath);
    const text = result.text || "";
    return extractMetricsFromLiteParseText(text, result);
  } catch (err) {
    logger.warn("liteparse failed", { error: err.message });
    return null;
  }
}

async function extractTextFromPdf(filePath) {
  const moduleRef = await import("pdf-parse");
  const pdfParse = moduleRef.default || moduleRef;
  const buffer = await fs.readFile(filePath);
  const parsed = await pdfParse(buffer);
  return parsed?.text || "";
}

async function extractTextFromImage(filePath) {
  const moduleRef = await import("tesseract.js");
  const createWorker = moduleRef.createWorker || moduleRef.default?.createWorker;

  if (!createWorker) {
    throw new Error("OCR worker not available.");
  }

  // Without an errorHandler tesseract.js rethrows worker errors on the main thread, so one corrupt
  // image would crash the whole server. The rejected recognize() promise already carries the error.
  const worker = await createWorker("eng", 1, {
    // Keep the downloaded language data out of the working directory (and out of git).
    cachePath: path.join(process.env.CHEERBUD_STORAGE_DIR || os.tmpdir(), "ocr-cache"),
    errorHandler: (error) => logger.warn("ocr worker error", { error: String(error?.message || error) })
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

export async function analyzeReportFile({ filePath, mimeType, notes, originalName, uploadedAt, liteParseEnabled = false }) {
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

  const liteParseMetrics = await tryLiteParse(filePath, mimeType, { liteParseEnabled });
  if (liteParseMetrics) {
    analysis.date = liteParseMetrics.date;
    analysis.metrics = liteParseMetrics.metrics;
    analysis.trendPoint = liteParseMetrics.trendPoint;
    analysis.metricCount = Object.keys(liteParseMetrics.metrics).length;
    analysis.source = "liteparse";
    return analysis;
  }

  const chunks = [];
  chunks.push(parseFallbackText({ notes, originalName }));

  try {
    if (mimeType === "application/pdf") {
      const text = await extractTextFromPdf(filePath);
      chunks.push(text);
      analysis.source = "pdf";
    } else if (mimeType.startsWith("image/")) {
      const text = await extractTextFromImage(filePath);
      chunks.push(text);
      analysis.source = "ocr";
    } else {
      analysis.source = "metadata";
    }
  } catch (error) {
    analysis.source = mimeType.startsWith("image/") ? "ocr-fallback" : "parser-fallback";
    analysis.parseWarning = error.message;
  }

  const combinedText = chunks.filter(Boolean).join("\n").replace(/\s+/g, " ").trim();
  analysis.textPreview = combinedText.slice(0, 600);

  const parsed = extractMetricsFromText(combinedText, fallbackDate);
  analysis.date = parsed.date;
  analysis.metrics = parsed.metrics;
  analysis.trendPoint = parsed.trendPoint;
  analysis.metricCount = Object.keys(parsed.metrics).length;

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
