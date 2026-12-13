import path from "node:path";
import { promises as fs } from "node:fs";
import crypto from "node:crypto";

import multer from "multer";

import { observationsFromReport } from "../store/reportObservations.js";
import {
  analyzeReportFile,
  buildReportInsights,
  mergeTrendSeries
} from "../services/reportAnalysisService.js";
import { bulkImportFromFolder } from "../services/bulkImportService.js";
import { resolveTargetId } from "../auth/profileAuth.js";

export function buildReportPublicPath(userId, storedName) {
  return `/uploads/${encodeURIComponent(userId)}/${encodeURIComponent(storedName)}`;
}

export function normalizeReportForClient(userId, report) {
  if (!report) return report;

  return {
    ...report,
    path: report.storedName ? buildReportPublicPath(userId, report.storedName) : report.path || null
  };
}

// Upload folder for the signed-in user only. Never derived from client headers or
// body fields; returns null when there is no session user so nothing is written.
export function resolveUploadDestination(req, uploadsDir) {
  if (!req.userId) return null;
  return path.join(uploadsDir, req.userId);
}

function average(values = []) {
  if (!values.length) return 0;
  return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2));
}

export function sanitizeIntegrationForClient(name, integration = {}) {
  const settings = integration.settings || {};

  if (name === "googleFit") {
    return {
      ...integration,
      settings: {
        hasAccessToken: Boolean(settings.accessToken)
      }
    };
  }

  if (name === "appleHealth") {
    return {
      ...integration,
      settings: {
        bridgeUrl: settings.bridgeUrl || "",
        hasApiKey: Boolean(settings.apiKey)
      }
    };
  }

  return integration;
}

function buildDashboard(userId, state) {
  const userData = state.userData[userId] || {
    reports: [],
    integrations: { googleFit: {}, appleHealth: {} }
  };
  const googleData = userData.integrations.googleFit?.data || {};
  const appleData = userData.integrations.appleHealth?.data || {};
  const reportInsights = buildReportInsights(userData.reports);

  const steps7d =
    Number(googleData.totals?.steps7d || 0) +
    Number(appleData.totals?.steps7d || 0) +
    Number(reportInsights.totals?.steps7d || 0);
  const calories7d =
    Number(googleData.totals?.calories7d || 0) +
    Number(appleData.totals?.calories7d || 0) +
    Number(reportInsights.totals?.calories7d || 0);

  const sleepCandidates = [
    Number(appleData.totals?.sleepAvgHours || 0),
    Number(googleData.totals?.sleepAvgHours || 0),
    Number(reportInsights.totals?.sleepAvgHours || 0)
  ].filter((value) => value > 0);
  const sleepAvgHours = Number(average(sleepCandidates).toFixed(1));

  const trend = mergeTrendSeries(googleData.trend || [], appleData.trend || [], reportInsights.trend || []).slice(-14);

  return {
    summary: {
      reportsUploaded: userData.reports.length,
      parsedReports: reportInsights.parsedReports,
      steps7d,
      calories7d,
      sleepAvgHours,
      avgHeartRateBpm: reportInsights.latest?.heartRateBpm || null,
      latestGlucoseMgDl: reportInsights.latest?.glucoseMgDl || null,
      latestWeightKg: reportInsights.latest?.weightKg || null,
      latestBloodPressure: reportInsights.latest?.bloodPressure || null,
      lastReportUploadedAt: userData.reports[0]?.uploadedAt || null
    },
    trend,
    integrations: {
      googleFit: sanitizeIntegrationForClient("googleFit", userData.integrations.googleFit),
      appleHealth: sanitizeIntegrationForClient("appleHealth", userData.integrations.appleHealth)
    },
    reports: userData.reports.slice(0, 12).map((report) => normalizeReportForClient(userId, report)),
    insights: reportInsights
  };
}

export function registerReportRoutes(app, { store, measureStore, uploadsDir, ocrCacheDir, requireSession, rateLimiters, requireRateLimit }) {
  const uploadExtensions = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/heic": ".heic",
    "image/heif": ".heif"
  };

  const storage = multer.diskStorage({
    destination: (req, _file, cb) => {
      const dest = resolveUploadDestination(req, uploadsDir);
      if (!dest) {
        const error = new Error("Not authenticated");
        error.status = 401;
        cb(error);
        return;
      }
      fs.mkdir(dest, { recursive: true })
        .then(() => cb(null, dest))
        .catch((error) => {
          console.warn(`[upload] Failed to create directory ${dest}:`, error?.message);
          cb(null, dest);
        });
    },
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}${uploadExtensions[file.mimetype] || ""}`);
    }
  });

  const upload = multer({
    storage,
    fileFilter: (_req, file, cb) => {
      if (Object.hasOwn(uploadExtensions, file.mimetype)) {
        cb(null, true);
        return;
      }

      const error = new Error("Only PDF and image files are allowed.");
      error.code = "UNSUPPORTED_FILE_TYPE";
      cb(error);
    },
    limits: {
      fileSize: 15 * 1024 * 1024
    }
  });

  // Report files are private health data: only the signed-in owner may read them.
  app.get("/uploads/:userId/:storedName", requireSession, async (req, res) => {
    const { userId, storedName } = req.params;
    const userData = userId === req.userId ? await store.getUserData(userId) : null;
    const report = userData?.reports.find((item) => item.storedName === storedName);
    if (!report) {
      return res.status(404).json({ error: "Not found" });
    }

    res.sendFile(path.join(uploadsDir, userId, report.storedName), {
      headers: {
        "Content-Type": report.mimeType,
        "Cache-Control": "private, no-store"
      }
    });
  });

  app.get("/api/dashboard", async (req, res) => {
    if (!rateLimiters.default(req)) {
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    try {
      const targetId = await resolveTargetId(req, store);
      const state = await store.getState();
      res.json(buildDashboard(targetId, state));
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });

  app.get("/api/reports", async (req, res) => {
    if (!rateLimiters.default(req)) {
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    try {
      const targetId = await resolveTargetId(req, store);
      const state = await store.getState();
      const userData = state.userData[targetId];
      res.json({
        reports: userData ? userData.reports.map((report) => normalizeReportForClient(targetId, report)) : []
      });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });

  // requireSession runs here as well as in the global /api/reports guard, so multer
  // never touches disk for an unauthenticated request even if route order changes.
  app.post("/api/reports/upload", requireSession, upload.single("report"), async (req, res) => {
    let targetId;
    try {
      targetId = await resolveTargetId(req, store);
    } catch (error) {
      if (req.file?.path) {
        await fs.unlink(req.file.path).catch(() => {});
      }
      return res.status(error.status || 500).json({ error: error.message });
    }

    if (!req.file) {
      res.status(400).json({ error: "No report file uploaded." });
      return;
    }

    const uploadedAt = new Date().toISOString();
    const filePath = req.file.path;

    const aiSettings = await store.getUserAiSettings(targetId);
    const liteParseEnabled = aiSettings?.liteParseEnabled || false;

    let analysis = {
      extractedAt: uploadedAt,
      source: "none",
      metrics: {},
      metricCount: 0,
      parserVersion: "2.0"
    };

    try {
      analysis = await analyzeReportFile({
        filePath,
        mimeType: req.file.mimetype,
        notes: req.body.notes || "",
        originalName: req.file.originalname,
        uploadedAt,
        liteParseEnabled,
        ocrCacheDir
      });
    } catch (error) {
      analysis.parseWarning = error.message;
    }

    const fileBuffer = await fs.readFile(filePath);
    const contentHash = crypto.createHash("sha256").update(fileBuffer).digest("hex");

    const report = {
      id: crypto.randomUUID(),
      originalName: req.file.originalname,
      storedName: req.file.filename,
      mimeType: req.file.mimetype,
      size: req.file.size,
      contentHash,
      notes: req.body.notes || "",
      uploadedAt,
      path: buildReportPublicPath(targetId, req.file.filename),
      analysis
    };

    await store.addReport(targetId, report);
    if (measureStore) {
      try {
        const { observations, legacy } = observationsFromReport(report);
        measureStore.addObservations(targetId, observations, legacy);
      } catch (error) {
        console.warn("[measures] Could not record report values:", error.message);
      }
    }
    res.status(201).json({ report });
  });

  app.post("/api/reports/bulk-import", async (req, res) => {
    let targetId;
    try {
      targetId = await resolveTargetId(req, store);
    } catch (error) {
      return res.status(error.status || 500).json({ error: error.message });
    }
    const { folderPath } = req.body || {};

    if (!folderPath) {
      return res.status(400).json({ error: "folderPath is required" });
    }

    try {
      const summary = await bulkImportFromFolder({
        folderPath,
        userId: targetId,
        store,
        measureStore,
        uploadsDir,
        ocrCacheDir
      });
      res.json(summary);
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });

  app.delete("/api/reports/:id", requireRateLimit(rateLimiters.default), async (req, res) => {
    const userId = req.userId;
    const reportId = req.params.id;

    await store.deleteReport(userId, reportId);
    measureStore?.deleteReportData(userId, reportId);
    res.json({ ok: true });
  });

  app.patch("/api/reports/:id", async (req, res) => {
    const userId = req.userId;
    const reportId = req.params.id;
    const { notes } = req.body || {};

    if (!notes) return res.status(400).json({ error: "notes required" });

    const updated = await store.updateReport(userId, reportId, { notes });
    if (!updated) return res.status(404).json({ error: "Report not found" });
    res.json({ report: normalizeReportForClient(userId, updated) });
  });
}
