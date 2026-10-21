import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import os from "node:os";

import dotenv from "dotenv";
import express from "express";
import multer from "multer";

import bcrypt from "bcrypt";
import { createSessionStore } from "./auth/sessionStore.js";
import { hashPin, verifyPin } from "./auth/pin.js";
import { createRequireSession, createRequireAdmin } from "./auth/middleware.js";
import { createRateLimiter } from "./auth/rateLimit.js";
import { auditLog } from "./auth/auditLog.js";
import { createDataStore } from "./store/dataStore.js";
import { fetchGoogleFitSummary } from "./services/googleFitService.js";
import { fetchAppleHealthSummary } from "./services/appleHealthService.js";
import {
  analyzeReportFile,
  buildLocalIntegrationFallback,
  buildReportInsights,
  mergeTrendSeries
} from "./services/reportAnalysisService.js";
import { generateAndStoreInsights } from "./services/llmService.js";
import { 
  detectICloudDrivePath, 
  getSyncPath, 
  syncState,
  readRemoteState
} from "./services/syncService.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, "../public");
const fallbackDesktopStorageDir = __dirname.includes(".asar")
  ? path.join(os.homedir(), "Library", "Application Support", "CheerBud Health", "storage")
  : null;
const configuredStorageDir = process.env.CHEERBUD_STORAGE_DIR
  ? path.resolve(process.env.CHEERBUD_STORAGE_DIR)
  : fallbackDesktopStorageDir
    ? fallbackDesktopStorageDir
  : path.resolve(__dirname, "..");
const uploadsDir = process.env.CHEERBUD_UPLOADS_DIR
  ? path.resolve(process.env.CHEERBUD_UPLOADS_DIR)
  : path.join(configuredStorageDir, "uploads");

const ocrCacheDir = path.join(configuredStorageDir, "ocr-cache");

await fs.mkdir(uploadsDir, { recursive: true });
await fs.mkdir(ocrCacheDir, { recursive: true });

const store = createDataStore({ storageDir: configuredStorageDir, uploadsDir });

const SYNC_CONFIG_FILE = path.join(configuredStorageDir, "sync-config.json");
const STATE_FILE = path.join(configuredStorageDir, "app-state.json");
const SYNC_INTERVAL_MS = Number(process.env.CHEERBUD_SYNC_INTERVAL_MS || 5 * 60 * 1000);

async function getSyncConfig() {
  try {
    return JSON.parse(await fs.readFile(SYNC_CONFIG_FILE, "utf8"));
  } catch {
    return { enabled: false, provider: "icloud" };
  }
}

async function saveSyncConfig(config) {
  await fs.writeFile(SYNC_CONFIG_FILE, JSON.stringify(config, null, 2), "utf8");
}

const PEPPER = process.env.CHEERBUD_PEPPER || "dev-pepper-change-in-production-32chars!";
const sessionStore = createSessionStore();
const requireSession = createRequireSession(() => sessionStore);

const rateLimiters = {
  createUser: createRateLimiter({ windowMs: 60_000, maxHits: 5, keyFn: req => req.ip }),
  patchUser: createRateLimiter({ windowMs: 60_000, maxHits: 10, keyFn: req => req.ip }),
  default: createRateLimiter({ windowMs: 60_000, maxHits: 100, keyFn: req => req.headers["x-session-id"] || req.ip }),
};

function requireRateLimit(limiter) {
  return (_req, res, next) => {
    if (!limiter(_req)) {
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    next();
  };
}

const loginAttempts = new Map();
const LOGIN_RATE_LIMIT = 10;

const app = express();
const preferredPort = Number(process.env.PORT || 3000);
// Health data stays on this machine unless HOST is set explicitly (e.g. 0.0.0.0 for LAN access).
const defaultHost = process.env.HOST || "127.0.0.1";

let syncInterval = null;
let initPromise = null;

function stopSyncScheduler() {
  if (syncInterval) {
    clearInterval(syncInterval);
    syncInterval = null;
  }
}

function isV2State(state) {
  return Boolean(
    state &&
      typeof state === "object" &&
      state.version === 2 &&
      state.metadata &&
      typeof state.metadata === "object" &&
      state.users &&
      typeof state.users === "object" &&
      !Array.isArray(state.users) &&
      state.userData &&
      typeof state.userData === "object" &&
      !Array.isArray(state.userData)
  );
}

function isLegacyV1State(state) {
  return Boolean(
    state &&
      typeof state === "object" &&
      !Array.isArray(state) &&
      (Array.isArray(state.reports) || state.integrations)
  );
}

async function readRawStateFile() {
  try {
    return JSON.parse(await fs.readFile(STATE_FILE, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

function sanitizeUsersForClient(users = {}) {
  return Object.values(users).map(({ pinHash, ...publicUser }) => publicUser);
}

async function getSetupSnapshot() {
  const rawState = await readRawStateFile();

  if (isV2State(rawState)) {
    return {
      hasUsers: Object.keys(rawState.users).length > 0,
      hasLegacyData: false,
      users: sanitizeUsersForClient(rawState.users)
    };
  }

  if (isLegacyV1State(rawState)) {
    return {
      hasUsers: false,
      hasLegacyData: true,
      users: []
    };
  }

  return {
    hasUsers: false,
    hasLegacyData: false,
    users: []
  };
}

function buildReportPublicPath(userId, storedName) {
  return `/uploads/${encodeURIComponent(userId)}/${encodeURIComponent(storedName)}`;
}

function normalizeReportForClient(userId, report) {
  if (!report) return report;

  return {
    ...report,
    path: report.storedName ? buildReportPublicPath(userId, report.storedName) : report.path || null
  };
}

async function runSyncCycle(syncDir) {
  const localState = await store.getState();
  const localTimestamp = new Date(localState.metadata.lastUpdatedAt).getTime();
  const result = await syncState({ localState, localTimestamp, syncDir });

  if (result.action === "pulled") {
    await store.saveState(result.state);
  }
}

async function startSyncScheduler() {
  stopSyncScheduler();
  const config = await getSyncConfig();
  if (!config.enabled) return;

  const syncDir = await getSyncPath({ syncProvider: config.provider });
  if (!syncDir) return;

  await runSyncCycle(syncDir);

  syncInterval = setInterval(() => {
    void runSyncCycle(syncDir).catch((err) => {
      console.warn("[sync] Periodic sync failed:", err.message);
    });
  }, SYNC_INTERVAL_MS);
}

async function ensureInitialized() {
  if (!initPromise) {
    initPromise = init().catch((error) => {
      initPromise = null;
      throw error;
    });
  }

  await initPromise;
}

app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin"
  });
  next();
});
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

app.get("/api/setup/status", async (_req, res) => {
  const snapshot = await getSetupSnapshot();
  res.json({
    hasUsers: snapshot.hasUsers,
    hasLegacyData: snapshot.hasLegacyData
  });
});

app.post("/api/setup/owner", requireRateLimit(rateLimiters.createUser), async (req, res) => {
  const snapshot = await getSetupSnapshot();
  if (snapshot.hasUsers) {
    return res.status(409).json({ error: "Setup already completed" });
  }

  const { name, pin } = req.body || {};
  if (!name || !pin) {
    return res.status(400).json({ error: "name and pin required" });
  }

  const pinHash = await hashPin(pin, PEPPER);
  const legacyState = snapshot.hasLegacyData ? await readRawStateFile() : null;
  const user = legacyState
    ? await store.migrateFromV1(legacyState, name, pinHash)
    : await store.createUser({ name, pinHash });

  await auditLog({
    type: legacyState ? "OWNER_CREATED_FROM_LEGACY" : "OWNER_CREATED",
    targetUserId: user.id
  });

  res.status(201).json({ user });
});

app.get("/api/auth/users", async (_req, res) => {
  const snapshot = await getSetupSnapshot();
  res.json({ users: snapshot.users });
});

app.use(express.static(publicDir));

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
    const userId = req.userId || req.headers["x-user-id"] || "default";
    const dest = path.join(uploadsDir, userId);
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

const AI_PROVIDERS = ["openai", "gemini"];

// API keys are write-only from the client's point of view.
function publicAiSettings(settings) {
  if (!settings) return settings;
  const { apiKey, ...rest } = settings;
  return { ...rest, hasApiKey: Boolean(apiKey) };
}

function average(values = []) {
  if (!values.length) return 0;
  return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2));
}

function sanitizeIntegrationForClient(name, integration = {}) {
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

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.use("/api/dashboard", requireSession);
app.use("/api/reports", requireSession);

app.get("/api/dashboard", async (req, res) => {
  if (!rateLimiters.default(req)) {
    return res.status(429).json({ error: "Too many requests. Try again later." });
  }
  const userId = req.userId;
  const state = await store.getState();
  res.json(buildDashboard(userId, state));
});

app.get("/api/reports", async (req, res) => {
  if (!rateLimiters.default(req)) {
    return res.status(429).json({ error: "Too many requests. Try again later." });
  }
  const userId = req.userId;
  const state = await store.getState();
  const userData = state.userData[userId];
  res.json({
    reports: userData ? userData.reports.map((report) => normalizeReportForClient(userId, report)) : []
  });
});

app.post("/api/reports/upload", upload.single("report"), async (req, res) => {
  const userId = req.userId;

  if (!req.file) {
    res.status(400).json({ error: "No report file uploaded." });
    return;
  }

  const uploadedAt = new Date().toISOString();
  const filePath = req.file.path;

  const aiSettings = await store.getUserAiSettings(userId);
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

  const report = {
    id: crypto.randomUUID(),
    originalName: req.file.originalname,
    storedName: req.file.filename,
    mimeType: req.file.mimetype,
    size: req.file.size,
    notes: req.body.notes || "",
    uploadedAt,
    path: buildReportPublicPath(userId, req.file.filename),
    analysis
  };

  await store.addReport(userId, report);
  res.status(201).json({ report });
});

app.delete("/api/reports/:id", requireRateLimit(rateLimiters.default), async (req, res) => {
  const userId = req.userId;
  const reportId = req.params.id;

  await store.deleteReport(userId, reportId);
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

app.post("/api/integrations/google-fit/sync", async (req, res, next) => {
  await new Promise((resolve) => requireSession(req, res, resolve));
  if (res.headersSent) return;
  const userId = req.userId;

  const state = await store.getState();
  const userData = state.userData[userId] || { reports: [], integrations: { googleFit: {}, appleHealth: {} } };
  const existing = userData.integrations.googleFit || {};
  const settings = existing.settings || {};
  const incomingAccessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken.trim() : "";
  const accessToken = incomingAccessToken || settings.accessToken || process.env.GOOGLE_FIT_ACCESS_TOKEN || "";

  try {
    if (!accessToken) {
      const fallback = buildLocalIntegrationFallback({
        provider: "googleFit",
        reports: userData.reports
      });

      const integrationState = await store.updateIntegration(userId, "googleFit", {
        connected: fallback.totals.steps7d > 0 || fallback.totals.calories7d > 0,
        lastSync: new Date().toISOString(),
        syncMode: "report-analysis",
        data: fallback
      });

      res.json({
        integration: sanitizeIntegrationForClient("googleFit", integrationState),
        warning: "No Google Fit token configured. Loaded health data from uploaded reports."
      });
      return;
    }

    const data = await fetchGoogleFitSummary({ accessToken });

    const integrationState = await store.updateIntegration(userId, "googleFit", {
      connected: true,
      lastSync: new Date().toISOString(),
      syncMode: "google-fit-api",
      lastError: null,
      settings: {
        ...(incomingAccessToken ? { accessToken: incomingAccessToken } : {})
      },
      data
    });

    res.json({ integration: sanitizeIntegrationForClient("googleFit", integrationState) });
  } catch (error) {
    const fallback = buildLocalIntegrationFallback({
      provider: "googleFit",
      reports: userData.reports
    });

    if (fallback.totals.steps7d > 0 || fallback.totals.calories7d > 0) {
      const integrationState = await store.updateIntegration(userId, "googleFit", {
        connected: true,
        lastSync: new Date().toISOString(),
        syncMode: "report-analysis",
        lastError: error.message,
        data: fallback
      });

      res.json({
        integration: sanitizeIntegrationForClient("googleFit", integrationState),
        warning: `Google Fit API sync failed (${error.message}). Loaded uploaded report data instead.`
      });
      return;
    }

    await store.updateIntegration(userId, "googleFit", {
      connected: false,
      lastError: error.message
    });
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/integrations/apple-health/sync", async (req, res, next) => {
  if (!rateLimiters.default(req)) {
    return res.status(429).json({ error: "Too many requests. Try again later." });
  }
  await new Promise((resolve) => requireSession(req, res, resolve));
  if (res.headersSent) return;
  const userId = req.userId;

  const state = await store.getState();
  const userData = state.userData[userId] || { reports: [], integrations: { googleFit: {}, appleHealth: {} } };
  const existing = userData.integrations.appleHealth || {};
  const settings = existing.settings || {};

  const incomingBridgeUrl = typeof req.body?.bridgeUrl === "string" ? req.body.bridgeUrl.trim() : "";
  const incomingApiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";

  const bridgeUrl = incomingBridgeUrl || settings.bridgeUrl || process.env.APPLE_HEALTH_BRIDGE_URL || "";
  const apiKey = incomingApiKey || settings.apiKey || process.env.APPLE_HEALTH_BRIDGE_KEY || "";

  try {
    if (!bridgeUrl) {
      const fallback = buildLocalIntegrationFallback({
        provider: "appleHealth",
        reports: userData.reports
      });

      const integrationState = await store.updateIntegration(userId, "appleHealth", {
        connected: fallback.totals.steps7d > 0 || fallback.totals.sleepAvgHours > 0,
        lastSync: new Date().toISOString(),
        syncMode: "report-analysis",
        data: fallback
      });

      res.json({
        integration: sanitizeIntegrationForClient("appleHealth", integrationState),
        warning: "No Apple Health bridge configured. Loaded health data from uploaded reports."
      });
      return;
    }

    const data = await fetchAppleHealthSummary({ bridgeUrl, apiKey });

    const integrationState = await store.updateIntegration(userId, "appleHealth", {
      connected: true,
      lastSync: new Date().toISOString(),
      syncMode: "apple-health-bridge",
      lastError: null,
      settings: {
        bridgeUrl,
        ...(incomingApiKey ? { apiKey: incomingApiKey } : {})
      },
      data
    });

    res.json({ integration: sanitizeIntegrationForClient("appleHealth", integrationState) });
  } catch (error) {
    const fallback = buildLocalIntegrationFallback({
      provider: "appleHealth",
      reports: userData.reports
    });

    if (fallback.totals.steps7d > 0 || fallback.totals.sleepAvgHours > 0) {
      const integrationState = await store.updateIntegration(userId, "appleHealth", {
        connected: true,
        lastSync: new Date().toISOString(),
        syncMode: "report-analysis",
        lastError: error.message,
        data: fallback
      });

      res.json({
        integration: sanitizeIntegrationForClient("appleHealth", integrationState),
        warning: `Apple Health bridge sync failed (${error.message}). Loaded uploaded report data instead.`
      });
      return;
    }

    await store.updateIntegration(userId, "appleHealth", {
      connected: false,
      lastError: error.message
    });
    res.status(400).json({ error: error.message });
  }
});

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const attempts = loginAttempts.get(ip) || [];
  const recent = attempts.filter((t) => now - t < 60_000);
  if (recent.length >= LOGIN_RATE_LIMIT) return false;
  recent.push(now);
  loginAttempts.set(ip, recent);
  return true;
}

app.post("/api/auth/login", async (req, res) => {
  const { userId, pin } = req.body || {};

  if (!userId || !pin) {
    return res.status(400).json({ error: "userId and pin required" });
  }

  const ip = req.ip || req.connection?.remoteAddress || "unknown";
  if (!checkLoginRateLimit(ip)) {
    return res.status(429).json({ error: "Too many attempts. Try again later." });
  }

  const user = await store.getUserWithPin(userId);
  if (!user) {
    return res.status(401).json({ error: "Invalid PIN" });
  }

  if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
    return res.status(401).json({ error: "Account temporarily locked" });
  }

  const valid = await verifyPin(pin, user.pinHash, PEPPER);
  if (!valid) {
    await store.recordFailedLogin(userId);
    await auditLog({ type: "LOGIN_FAILED", userId: user.id });
    return res.status(401).json({ error: "Invalid PIN" });
  }

  await store.clearFailedLogin(userId);
  const { sessionId } = await sessionStore.createSession(userId);

  await auditLog({ type: "LOGIN_SUCCESS", userId: user.id });

  res.json({ sessionId, userId: user.id, name: user.name, isAdmin: user.isAdmin });
});

app.post("/api/auth/logout", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (sessionId) {
    await sessionStore.invalidateSession(sessionId);
  }
  res.json({ ok: true });
});

app.get("/api/auth/session", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const session = await sessionStore.getSession(sessionId);
  if (!session) {
    return res.status(401).json({ error: "Session expired" });
  }

  const user = await store.getUser(session.userId);
  if (!user) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  res.json({ sessionId, userId: user.id, name: user.name, isAdmin: user.isAdmin });
});

app.get("/api/users", requireRateLimit(rateLimiters.default), async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const user = await store.getUser(session.userId);
  if (!user || !user.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const users = await store.getUsers();
  res.json({ users });
});

app.post("/api/users", requireRateLimit(rateLimiters.createUser), async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const { name, pin } = req.body || {};
  if (!name || !pin) return res.status(400).json({ error: "name and pin required" });

  try {
    const pinHash = await hashPin(pin, PEPPER);
    const user = await store.createUser({ name, pinHash });
    await auditLog({ type: "USER_CREATED", adminUserId: session.userId, targetUserId: user.id });
    res.status(201).json({ user });
  } catch (err) {
    if (err.message.includes("Maximum")) {
      return res.status(400).json({ error: err.message });
    }
    throw err;
  }
});

app.get("/api/users/me", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const user = await store.getUser(session.userId);
  if (!user) return res.status(401).json({ error: "Not authenticated" });

  res.json({ user });
});

app.patch("/api/users/me", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const { name, currentPin, newPin } = req.body || {};

  if (newPin) {
    if (!currentPin) return res.status(400).json({ error: "currentPin required to change PIN" });

    const user = await store.getUserWithPin(session.userId);
    const valid = await verifyPin(currentPin, user.pinHash, PEPPER);
    if (!valid) return res.status(401).json({ error: "Invalid PIN" });

    const newHash = await hashPin(newPin, PEPPER);
    await store.updateUser(session.userId, { name: name || user.name, pinHash: newHash });
    await sessionStore.invalidateUserSessions(session.userId);
  } else if (name) {
    await store.updateUser(session.userId, { name });
  } else {
    return res.status(400).json({ error: "Nothing to update" });
  }

  const updated = await store.getUser(session.userId);
  res.json({ user: updated });
});

app.delete("/api/users/:id", requireRateLimit(rateLimiters.patchUser), async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const targetId = req.params.id;
  if (targetId === session.userId) {
    return res.status(400).json({ error: "Cannot delete yourself" });
  }

  await sessionStore.invalidateUserSessions(targetId);
  await store.deleteUser(targetId);
  await auditLog({ type: "USER_DELETED", adminUserId: session.userId, targetUserId: targetId });
  res.json({ ok: true });
});

app.patch("/api/users/:id", requireRateLimit(rateLimiters.patchUser), async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const targetId = req.params.id;
  const { name, pin } = req.body || {};
  const updates = {};
  if (name) updates.name = name;
  if (pin) updates.pinHash = await hashPin(pin, PEPPER);

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: "Nothing to update" });
  }

  const updated = await store.updateUser(targetId, updates);
  if (pin) await sessionStore.invalidateUserSessions(targetId);

  res.json({ user: updated });
});

app.get("/api/insights/settings", requireRateLimit(rateLimiters.default), async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const settings = await store.getUserAiSettings(session.userId);
  res.json({ settings: publicAiSettings(settings) });
});

app.patch("/api/insights/settings", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const { enabled, provider, apiKey, liteParseEnabled } = req.body || {};

  if (provider !== undefined && !AI_PROVIDERS.includes(provider)) {
    return res.status(400).json({ error: `provider must be one of: ${AI_PROVIDERS.join(", ")}` });
  }

  const updates = {};
  if (typeof enabled === "boolean") updates.enabled = enabled;
  if (provider) updates.provider = provider;
  if (apiKey) updates.apiKey = apiKey;
  if (typeof liteParseEnabled === "boolean") updates.liteParseEnabled = liteParseEnabled;

  const settings = await store.updateUserAiSettings(session.userId, updates);
  res.json({ settings: publicAiSettings(settings) });
});

app.post("/api/insights/generate", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const aiSettings = await store.getUserAiSettings(session.userId);

  if (!aiSettings.enabled) {
    return res.status(403).json({ error: "AI insights are disabled. Enable them in Settings." });
  }

  const userData = await store.getUserData(session.userId);
  const isGemini = aiSettings.provider === "gemini";
  const apiKey = aiSettings.apiKey || (isGemini ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY);

  if (!apiKey) {
    const providerName = isGemini ? "Gemini" : "OpenAI";
    return res.status(400).json({
      error: `No ${providerName} API key configured. Add ${providerName.toUpperCase()}_API_KEY env var or enter your key in Settings.`
    });
  }

  try {
    const result = await generateAndStoreInsights(userData, { apiKey, provider: aiSettings.provider });

    await store.updateUserAiSettings(session.userId, {
      lastInsight: result.summary,
      lastInsightAt: result.generatedAt
    });

    res.json({ insight: result });
  } catch (err) {
    res.status(500).json({ error: `Insights generation failed: ${err.message}` });
  }
});

app.get("/api/insights/latest", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const aiSettings = await store.getUserAiSettings(session.userId);

  res.json({
    insight: aiSettings.lastInsight || null,
    generatedAt: aiSettings.lastInsightAt || null,
    enabled: aiSettings.enabled || false
  });
});

app.get("/api/sync/status", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const config = await getSyncConfig();
  const syncDir = await getSyncPath({ syncProvider: config.provider });
  const remote = syncDir ? await readRemoteState(syncDir) : null;

  res.json({
    enabled: config.enabled,
    provider: config.provider,
    iCloudAvailable: !!detectICloudDrivePath(),
    lastSyncedAt: remote?.modifiedAt || null
  });
});

app.patch("/api/sync/settings", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const user = await store.getUser(session.userId);
  if (!user || !user.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const { enabled, provider } = req.body || {};
  const config = await getSyncConfig();
  if (typeof enabled === "boolean") config.enabled = enabled;
  if (provider) config.provider = provider;

  await saveSyncConfig(config);

  if (config.enabled) {
    startSyncScheduler();
  } else {
    stopSyncScheduler();
  }

  res.json({ config });
});

app.post("/api/sync/trigger", requireRateLimit(rateLimiters.default), async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const config = await getSyncConfig();
  if (!config.enabled) {
    return res.status(400).json({ error: "Sync is not enabled" });
  }

  const syncDir = await getSyncPath({ syncProvider: config.provider });
  if (!syncDir) {
    return res.status(400).json({ error: "iCloud Drive not available on this device" });
  }

  const localState = await store.getState();
  const localTimestamp = new Date(localState.metadata.lastUpdatedAt).getTime();

  const result = await syncState({
    localState,
    localTimestamp,
    syncDir
  });

  if (result.action === "pulled") {
    await store.saveState(result.state);
  }

  res.json({
    action: result.action,
    timestamp: new Date().toISOString()
  });
});

app.get("/api/export", requireRateLimit(rateLimiters.default), async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const state = await store.getState();

  await auditLog({ type: "EXPORT", adminUserId: session.userId });

  res.json(state);
});

app.post("/api/import", requireRateLimit(rateLimiters.patchUser), async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const { state } = req.body || {};
  if (!state || typeof state !== "object") {
    return res.status(400).json({ error: "state object required" });
  }

  if (!isV2State(state)) {
    return res.status(400).json({ error: "Invalid state format" });
  }

  const missingPinHashes = Object.values(state.users).some(
    (user) => typeof user?.pinHash !== "string" || user.pinHash.length === 0
  );
  if (missingPinHashes) {
    return res.status(400).json({ error: "Imported users must include pinHash values" });
  }

  await store.saveState(state);

  await auditLog({ type: "IMPORT", adminUserId: session.userId });

  res.json({ ok: true });
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError || error.code === "UNSUPPORTED_FILE_TYPE") {
    res.status(400).json({ error: error.message });
    return;
  }

  const status = Number(error.status || error.statusCode);
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: error.expose === false ? "Bad request" : error.message });
    return;
  }

  console.error("[server] Unhandled error:", error);
  res.status(500).json({ error: "Internal server error" });
});

app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

function listenOnPort({ port, host }) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      const address = server.address();
      const activePort =
        typeof address === "object" && address && "port" in address ? address.port : Number(port);
      resolve({ server, port: activePort });
    });

    server.once("error", (error) => {
      reject(error);
    });
  });
}

async function init() {
  const snapshot = await getSetupSnapshot();

  if (snapshot.hasLegacyData) {
    console.log("[init] Legacy v1 data detected — complete owner setup to import it.");
  } else if (!snapshot.hasUsers) {
    console.log("[init] No users found — onboarding needed");
  }

  const syncConfig = await getSyncConfig();
  if (syncConfig.enabled) {
    await startSyncScheduler();
  } else {
    stopSyncScheduler();
  }
}

export async function startServer({ port = preferredPort, maxFallbacks = 20, host = defaultHost } = {}) {
  await ensureInitialized();
  let currentPort = Number.isFinite(Number(port)) ? Number(port) : 3000;
  let attempts = 0;

  while (true) {
    try {
      const { server, port: activePort } = await listenOnPort({ port: currentPort, host });
      console.log(`Health app running on http://${host === "0.0.0.0" ? "localhost" : host}:${activePort}`);
      return { server, port: activePort };
    } catch (error) {
      if (error?.code === "EADDRINUSE" && attempts < maxFallbacks) {
        attempts += 1;
        currentPort += 1;
        console.warn(`Port ${currentPort - 1} is busy, retrying on ${currentPort}...`);
        continue;
      }

      throw error;
    }
  }
}

export { app };

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isDirectRun) {
  startServer({ port: preferredPort }).catch((error) => {
    console.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  });
}
