import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import os from "node:os";

import dotenv from "dotenv";
import express from "express";
import multer from "multer";

import { createSessionStore } from "./auth/sessionStore.js";
import { hashPin, verifyPin } from "./auth/pin.js";
import { createRequireSession } from "./auth/middleware.js";
import { createRateLimiter } from "./auth/rateLimit.js";
import { auditLog } from "./auth/auditLog.js";
import { logger, errorFields } from "./lib/logger.js";
import { securityHeaders, noStoreApi, createHostGuard } from "./lib/security.js";
import {
  validateName,
  validateNotes,
  validateApiSecret,
  validateHttpUrl,
  validateEnum,
  validateId,
  validateStateDocument,
  stripControl
} from "./lib/validate.js";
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

const APP_VERSION = JSON.parse(
  await fs.readFile(new URL("../package.json", import.meta.url), "utf8")
).version;
const startedAt = Date.now();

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

await fs.mkdir(uploadsDir, { recursive: true });

const store = createDataStore({ storageDir: configuredStorageDir });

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
  await fs.writeFile(SYNC_CONFIG_FILE, JSON.stringify(config, null, 2), { encoding: "utf8", mode: 0o600 });
}

// The legacy default pepper is kept so existing installs keep working; set CHEERBUD_PEPPER for new ones.
const DEFAULT_PEPPER = "dev-pepper-change-in-production-32chars!";
const PEPPER = process.env.CHEERBUD_PEPPER || DEFAULT_PEPPER;
if (PEPPER === DEFAULT_PEPPER && process.env.NODE_ENV !== "test") {
  logger.warn("CHEERBUD_PEPPER is not set; using the built-in default pepper. Set a unique value (see docs/DEPLOYMENT.md).");
}
const sessionStore = createSessionStore();
const requireSession = createRequireSession(() => sessionStore);

const rateLimiters = {
  createUser: createRateLimiter({ windowMs: 60_000, maxHits: 5, keyFn: (req) => req.userId || req.ip }),
  patchUser: createRateLimiter({ windowMs: 60_000, maxHits: 10, keyFn: (req) => req.userId || req.ip }),
  // Keyed by the authenticated user (set by requireSession) or the client IP; never by a client-supplied header.
  default: createRateLimiter({ windowMs: 60_000, maxHits: 200, keyFn: (req) => req.userId || req.ip }),
  login: createRateLimiter({ windowMs: 60_000, maxHits: 10, keyFn: (req) => req.ip || "unknown" })
};

function requireRateLimit(limiter) {
  return (_req, res, next) => {
    if (!limiter(_req)) {
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    next();
  };
}

const app = express();
app.disable("x-powered-by");
if (process.env.CHEERBUD_TRUST_PROXY) {
  const raw = process.env.CHEERBUD_TRUST_PROXY;
  app.set("trust proxy", /^\d+$/.test(raw) ? Number(raw) : raw === "true" ? true : raw);
}

// Express 4 does not catch rejected promises from async handlers; forward them to the error handler.
for (const method of ["get", "post", "put", "patch", "delete", "use"]) {
  const original = app[method].bind(app);
  app[method] = (...args) => {
    if (method === "get" && args.length === 1) return original(...args); // settings getter
    return original(
      ...args.map((arg) =>
        typeof arg === "function" && arg.length < 4
          ? (req, res, next) => {
              try {
                const result = arg(req, res, next);
                if (result && typeof result.catch === "function") result.catch(next);
              } catch (error) {
                next(error);
              }
            }
          : arg
      )
    );
  };
}
const preferredPort = Number(process.env.PORT || 3000);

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

// Report files are only reachable through the authenticated /api/reports/:id/file route.
function buildReportPublicPath(_userId, reportId) {
  return `/api/reports/${encodeURIComponent(reportId)}/file`;
}

function normalizeReportForClient(userId, report) {
  if (!report) return report;

  return {
    ...report,
    path: report.storedName ? buildReportPublicPath(userId, report.id) : null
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
      logger.warn("periodic sync failed", errorFields(err));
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

app.use(createHostGuard(process.env.CHEERBUD_ALLOWED_HOSTS));
app.use(securityHeaders);
app.use("/api", noStoreApi);

// Imports can legitimately be large (full state export); everything else stays small.
app.use("/api/import", express.json({ limit: process.env.CHEERBUD_IMPORT_LIMIT || "25mb" }));
app.use(express.json({ limit: "256kb" }));
app.use(express.urlencoded({ extended: false, limit: "256kb" }));

// Public API surface. Everything else under /api requires a valid session and is rate limited per user.
const PUBLIC_API_PATHS = new Set([
  "/health",
  "/setup/status",
  "/setup/owner",
  "/auth/users",
  "/auth/login",
  "/auth/logout",
  "/auth/session"
]);
app.use("/api", (req, res, next) => {
  if (PUBLIC_API_PATHS.has(req.path)) return next();
  return requireSession(req, res, () => {
    if (!rateLimiters.default(req)) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    next();
  });
});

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

  const { name: rawName, pin } = req.body || {};
  if (!rawName || !pin) {
    return res.status(400).json({ error: "name and pin required" });
  }
  const nameCheck = validateName(rawName);
  if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.error });
  const name = nameCheck.value;
  if (typeof pin !== "string" || !/^\d{4,6}$/.test(pin)) {
    return res.status(400).json({ error: "PIN must be 4-6 digits" });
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

app.use(express.static(publicDir, { index: "index.html", dotfiles: "ignore" }));
// Fonts are served from the installed @fontsource packages so the UI makes no third-party requests.
app.use("/vendor/fonts", express.static(path.resolve(__dirname, "../node_modules/@fontsource"), { dotfiles: "ignore", maxAge: "7d" }));

const UPLOAD_TYPES = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/heic": ".heic",
  "image/heif": ".heif"
};

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    // Only the authenticated user id is ever used for the path; never a client-supplied header.
    const idCheck = validateId(req.userId);
    if (!idCheck.ok) return cb(new Error("Not authenticated"));
    const dest = path.join(uploadsDir, idCheck.value);
    fs.mkdir(dest, { recursive: true, mode: 0o700 })
      .then(() => cb(null, dest))
      .catch((error) => cb(error));
  },
  filename: (_req, file, cb) => {
    // Extension comes from the validated MIME type, never from the client-supplied file name.
    const extension = UPLOAD_TYPES[file.mimetype] || "";
    cb(null, `${crypto.randomUUID()}${extension}`);
  }
});

const upload = multer({
  storage,
  fileFilter: (_req, file, cb) => {
    if (Object.hasOwn(UPLOAD_TYPES, file.mimetype)) {
      cb(null, true);
      return;
    }

    cb(new Error("Only PDF and image files are allowed."));
  },
  limits: {
    fileSize: 15 * 1024 * 1024,
    files: 1,
    fields: 10,
    fieldSize: 16 * 1024
  }
});

// The stored API key is write-only: the client only learns whether one is set.
function sanitizeAiSettings(settings) {
  const { apiKey, ...rest } = settings || {};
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

// Liveness + readiness in one: 200 only when the state file is readable and the storage dir is writable.
app.get("/api/health", async (_req, res) => {
  const checks = { storage: "ok", state: "ok" };
  try {
    await fs.access(configuredStorageDir, fs.constants.W_OK);
  } catch {
    checks.storage = "unwritable";
  }
  try {
    await store.getState();
  } catch {
    checks.state = "unreadable";
  }
  const healthy = Object.values(checks).every((value) => value === "ok");
  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    version: APP_VERSION,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    checks,
    timestamp: new Date().toISOString()
  });
});

function cleanFileName(name) {
  return stripControl(name || "report").slice(0, 200);
}

// Serve a report file only to its owner, with a fixed content type and no sniffing.
app.get("/api/reports/:id/file", async (req, res) => {
  const idCheck = validateId(req.params.id);
  if (!idCheck.ok) return res.status(404).json({ error: "Report not found" });
  const userData = await store.getUserData(req.userId);
  const report = userData?.reports.find((r) => r.id === idCheck.value);
  if (!report || !report.storedName || !Object.hasOwn(UPLOAD_TYPES, report.mimeType)) {
    return res.status(404).json({ error: "Report not found" });
  }
  const filePath = path.join(uploadsDir, req.userId, path.basename(report.storedName));
  res.setHeader("Content-Type", report.mimeType);
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("Cache-Control", "private, no-store");
  res.sendFile(filePath, { dotfiles: "deny" }, (error) => {
    if (error && !res.headersSent) res.status(404).json({ error: "Report file not found" });
  });
});

app.get("/api/dashboard", async (req, res) => {
  const userId = req.userId;
  const state = await store.getState();
  res.json(buildDashboard(userId, state));
});

app.get("/api/reports", async (req, res) => {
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

  const notesRaw = req.body?.notes;
  if (notesRaw !== undefined && (typeof notesRaw !== "string" || notesRaw.length > 2000)) {
    await fs.unlink(req.file?.path).catch(() => {});
    return res.status(400).json({ error: "notes must be a string of at most 2000 characters" });
  }
  const notes = (notesRaw || "").trim();
  const uploadedAt = new Date().toISOString();
  const filePath = req.file.path;
  const reportId = crypto.randomUUID();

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
      notes,
      originalName: cleanFileName(req.file.originalname),
      uploadedAt,
      liteParseEnabled
    });
  } catch (error) {
    analysis.parseWarning = error.message;
  }

  const report = {
    id: reportId,
    originalName: cleanFileName(req.file.originalname),
    storedName: req.file.filename,
    mimeType: req.file.mimetype,
    size: req.file.size,
    notes,
    uploadedAt,
    path: buildReportPublicPath(userId, reportId),
    analysis
  };

  try {
    await store.addReport(userId, report);
  } catch (error) {
    await fs.unlink(filePath).catch(() => {});
    throw error;
  }
  res.status(201).json({ report });
});

app.delete("/api/reports/:id", async (req, res) => {
  const userId = req.userId;
  const reportId = req.params.id;

  const idCheck = validateId(reportId);
  if (!idCheck.ok) return res.status(404).json({ error: "Report not found" });

  const userData = await store.getUserData(userId);
  if (!userData) return res.status(401).json({ error: "Not authenticated" });
  const existing = userData.reports.find((r) => r.id === idCheck.value);
  if (!existing) return res.status(404).json({ error: "Report not found" });

  await store.deleteReport(userId, idCheck.value);
  if (existing.storedName) {
    // Remove the uploaded file with the record so deleted health documents do not linger on disk.
    await fs.unlink(path.join(uploadsDir, userId, path.basename(existing.storedName))).catch(() => {});
  }
  res.json({ ok: true });
});

app.patch("/api/reports/:id", async (req, res) => {
  const userId = req.userId;
  const reportId = req.params.id;
  const notesCheck = validateNotes((req.body || {}).notes);
  if (!notesCheck.ok) return res.status(400).json({ error: notesCheck.error });

  const idCheck = validateId(reportId);
  if (!idCheck.ok) return res.status(404).json({ error: "Report not found" });

  const updated = await store.updateReport(userId, idCheck.value, { notes: notesCheck.value });
  if (!updated) return res.status(404).json({ error: "Report not found" });
  res.json({ report: normalizeReportForClient(userId, updated) });
});

app.post("/api/integrations/google-fit/sync", async (req, res) => {
  const userId = req.userId;

  const state = await store.getState();
  const userData = state.userData[userId] || { reports: [], integrations: { googleFit: {}, appleHealth: {} } };
  const existing = userData.integrations.googleFit || {};
  const settings = existing.settings || {};
  const rawToken = req.body?.accessToken;
  if (rawToken !== undefined && rawToken !== "" && !validateApiSecret(rawToken, "accessToken").ok) {
    return res.status(400).json({ error: "accessToken is invalid" });
  }
  const incomingAccessToken = typeof rawToken === "string" ? rawToken.trim() : "";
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

app.post("/api/integrations/apple-health/sync", async (req, res) => {
  const userId = req.userId;

  const state = await store.getState();
  const userData = state.userData[userId] || { reports: [], integrations: { googleFit: {}, appleHealth: {} } };
  const existing = userData.integrations.appleHealth || {};
  const settings = existing.settings || {};

  const rawBridge = req.body?.bridgeUrl;
  const rawKey = req.body?.apiKey;
  if (rawBridge !== undefined && rawBridge !== "" && !validateHttpUrl(rawBridge).ok) {
    return res.status(400).json({ error: validateHttpUrl(rawBridge).error });
  }
  if (rawKey !== undefined && rawKey !== "" && !validateApiSecret(rawKey, "apiKey").ok) {
    return res.status(400).json({ error: "apiKey is invalid" });
  }
  const incomingBridgeUrl = typeof rawBridge === "string" ? rawBridge.trim() : "";
  const incomingApiKey = typeof rawKey === "string" ? rawKey.trim() : "";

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

app.post("/api/auth/login", async (req, res) => {
  const { userId, pin } = req.body || {};

  if (!userId || !pin) {
    return res.status(400).json({ error: "userId and pin required" });
  }
  if (typeof userId !== "string" || typeof pin !== "string" || !validateId(userId).ok) {
    return res.status(400).json({ error: "Invalid credentials format" });
  }

  if (!rateLimiters.login(req)) {
    res.setHeader("Retry-After", "60");
    return res.status(429).json({ error: "Too many attempts. Try again later." });
  }

  const user = await store.getUserWithPin(userId);
  if (!user) {
    return res.status(401).json({ error: "Invalid PIN" });
  }

  if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
    const retryAfter = Math.max(1, Math.ceil((new Date(user.lockedUntil) - Date.now()) / 1000));
    res.setHeader("Retry-After", String(retryAfter));
    await auditLog({ type: "LOGIN_BLOCKED_LOCKED", userId: user.id });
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

app.get("/api/users", async (req, res) => {
  const session = { userId: req.userId };

  const user = await store.getUser(session.userId);
  if (!user || !user.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const users = await store.getUsers();
  res.json({ users });
});

app.post("/api/users", requireRateLimit(rateLimiters.createUser), async (req, res) => {
  const session = { userId: req.userId };

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const { name: rawName, pin } = req.body || {};
  if (!rawName || !pin) return res.status(400).json({ error: "name and pin required" });
  const nameCheck = validateName(rawName);
  if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.error });
  if (typeof pin !== "string" || !/^\d{4,6}$/.test(pin)) return res.status(400).json({ error: "PIN must be 4-6 digits" });
  const name = nameCheck.value;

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
  const session = { userId: req.userId };

  const user = await store.getUser(session.userId);
  if (!user) return res.status(401).json({ error: "Not authenticated" });

  res.json({ user });
});

app.patch("/api/users/me", async (req, res) => {
  const session = { userId: req.userId };

  const { name: rawName, currentPin, newPin } = req.body || {};
  let name;
  if (rawName !== undefined && rawName !== "") {
    const nameCheck = validateName(rawName);
    if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.error });
    name = nameCheck.value;
  }

  if (newPin) {
    if (!currentPin) return res.status(400).json({ error: "currentPin required to change PIN" });
    if (typeof newPin !== "string" || !/^\d{4,6}$/.test(newPin)) return res.status(400).json({ error: "PIN must be 4-6 digits" });
    if (typeof currentPin !== "string") return res.status(400).json({ error: "currentPin must be a string" });

    const user = await store.getUserWithPin(session.userId);
    if (!user) return res.status(401).json({ error: "Not authenticated" });
    if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
      return res.status(401).json({ error: "Account temporarily locked" });
    }
    const valid = await verifyPin(currentPin, user.pinHash, PEPPER);
    if (!valid) {
      await store.recordFailedLogin(session.userId);
      await auditLog({ type: "PIN_CHANGE_FAILED", userId: session.userId });
      return res.status(401).json({ error: "Invalid PIN" });
    }

    const newHash = await hashPin(newPin, PEPPER);
    await store.updateUser(session.userId, { name: name || user.name, pinHash: newHash });
    await store.clearFailedLogin(session.userId);
    await sessionStore.invalidateUserSessions(session.userId);
    await auditLog({ type: "PIN_CHANGED", userId: session.userId });
  } else if (name) {
    await store.updateUser(session.userId, { name });
  } else {
    return res.status(400).json({ error: "Nothing to update" });
  }

  const updated = await store.getUser(session.userId);
  res.json({ user: updated });
});

app.delete("/api/users/:id", requireRateLimit(rateLimiters.patchUser), async (req, res) => {
  const session = { userId: req.userId };

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const targetId = req.params.id;
  if (targetId === session.userId) {
    return res.status(400).json({ error: "Cannot delete yourself" });
  }
  if (!validateId(targetId).ok || !(await store.getUser(targetId))) {
    return res.status(404).json({ error: "User not found" });
  }

  await sessionStore.invalidateUserSessions(targetId);
  await store.deleteUser(targetId);
  await auditLog({ type: "USER_DELETED", adminUserId: session.userId, targetUserId: targetId });
  res.json({ ok: true });
});

app.patch("/api/users/:id", requireRateLimit(rateLimiters.patchUser), async (req, res) => {
  const session = { userId: req.userId };

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const idCheck = validateId(req.params.id);
  if (!idCheck.ok) return res.status(404).json({ error: "User not found" });
  const targetId = idCheck.value;
  const { name: rawName, pin } = req.body || {};
  const updates = {};
  if (rawName) {
    const nameCheck = validateName(rawName);
    if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.error });
    updates.name = nameCheck.value;
  }
  if (pin) {
    if (typeof pin !== "string" || !/^\d{4,6}$/.test(pin)) return res.status(400).json({ error: "PIN must be 4-6 digits" });
    updates.pinHash = await hashPin(pin, PEPPER);
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: "Nothing to update" });
  }

  if (!(await store.getUser(targetId))) return res.status(404).json({ error: "User not found" });
  const updated = await store.updateUser(targetId, updates);
  if (pin) {
    await sessionStore.invalidateUserSessions(targetId);
    await auditLog({ type: "PIN_RESET_BY_ADMIN", adminUserId: session.userId, targetUserId: targetId });
  }

  res.json({ user: updated });
});

app.get("/api/insights/settings", async (req, res) => {
  const session = { userId: req.userId };

  const settings = await store.getUserAiSettings(session.userId);
  res.json({ settings: sanitizeAiSettings(settings) });
});

app.patch("/api/insights/settings", async (req, res) => {
  const session = { userId: req.userId };

  const { enabled, provider, apiKey, liteParseEnabled } = req.body || {};

  const updates = {};
  if (typeof enabled === "boolean") updates.enabled = enabled;
  if (provider) {
    const providerCheck = validateEnum(provider, ["openai", "gemini"], "provider");
    if (!providerCheck.ok) return res.status(400).json({ error: providerCheck.error });
    updates.provider = providerCheck.value;
  }
  if (apiKey) {
    const keyCheck = validateApiSecret(apiKey, "apiKey");
    if (!keyCheck.ok) return res.status(400).json({ error: keyCheck.error });
    updates.apiKey = keyCheck.value;
  }
  if (typeof liteParseEnabled === "boolean") updates.liteParseEnabled = liteParseEnabled;

  const settings = await store.updateUserAiSettings(session.userId, updates);
  res.json({ settings: sanitizeAiSettings(settings) });
});

app.post("/api/insights/generate", async (req, res) => {
  const session = { userId: req.userId };

  const aiSettings = await store.getUserAiSettings(session.userId);

  if (!aiSettings.enabled) {
    return res.status(403).json({ error: "AI insights are disabled. Enable them in Settings." });
  }

  const userData = await store.getUserData(session.userId);
  const apiKey = aiSettings.apiKey || process.env.OPENAI_API_KEY;

  if (!apiKey) {
    return res.status(400).json({ error: "No OpenAI API key configured. Add OPENAI_API_KEY env var or enter your key in Settings." });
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
  const session = { userId: req.userId };

  const aiSettings = await store.getUserAiSettings(session.userId);

  res.json({
    insight: aiSettings.lastInsight || null,
    generatedAt: aiSettings.lastInsightAt || null,
    enabled: aiSettings.enabled || false
  });
});

app.get("/api/sync/status", async (_req, res) => {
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
  const session = { userId: req.userId };

  const user = await store.getUser(session.userId);
  if (!user || !user.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const { enabled, provider } = req.body || {};
  const config = await getSyncConfig();
  if (typeof enabled === "boolean") config.enabled = enabled;
  if (provider) {
    const providerCheck = validateEnum(provider, ["icloud"], "provider");
    if (!providerCheck.ok) return res.status(400).json({ error: providerCheck.error });
    config.provider = providerCheck.value;
  }

  await saveSyncConfig(config);

  if (config.enabled) {
    startSyncScheduler().catch((err) => logger.warn("sync scheduler failed to start", errorFields(err)));
  } else {
    stopSyncScheduler();
  }

  res.json({ config });
});

app.post("/api/sync/trigger", async (_req, res) => {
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

app.get("/api/export", async (req, res) => {
  const session = { userId: req.userId };

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const state = await store.getState();

  await auditLog({ type: "EXPORT", adminUserId: session.userId });

  res.setHeader("Content-Disposition", 'attachment; filename="cheerbud-export.json"');
  res.json(state);
});

app.post("/api/import", requireRateLimit(rateLimiters.patchUser), async (req, res) => {
  const session = { userId: req.userId };

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const { state } = req.body || {};
  if (!state || typeof state !== "object") {
    return res.status(400).json({ error: "state object required" });
  }

  if (!isV2State(state)) {
    return res.status(400).json({ error: "Invalid state format" });
  }

  const stateCheck = validateStateDocument(state);
  if (!stateCheck.ok) {
    return res.status(400).json({ error: stateCheck.error });
  }

  await store.saveState(state);
  // Imported users/PINs replace the current ones, so every existing session is void.
  await sessionStore.invalidateAll();

  await auditLog({ type: "IMPORT", adminUserId: session.userId });

  res.json({ ok: true });
});

app.all(["/api/*", "/uploads/*"], (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.use((error, req, res, _next) => {
  if (res.headersSent) return _next(error);

  if (error instanceof multer.MulterError) {
    const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({ error: error.message });
  }
  if (error?.message === "Only PDF and image files are allowed.") {
    return res.status(415).json({ error: error.message });
  }
  // body-parser and similar middleware attach a safe 4xx status (malformed JSON, payload too large).
  const status = Number(error?.status || error?.statusCode);
  if (status >= 400 && status < 500) {
    return res.status(status).json({ error: status === 413 ? "Request body too large" : "Malformed request" });
  }
  if (typeof error?.message === "string" && /^Maximum of \d+ users$/.test(error.message)) {
    return res.status(400).json({ error: error.message });
  }

  logger.error("unhandled request error", { method: req.method, path: req.path, ...errorFields(error) });
  res.status(500).json({ error: "Internal server error" });
});

function listenOnPort({ port, host }) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host || process.env.CHEERBUD_HOST || "127.0.0.1", () => {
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
    logger.info("legacy v1 data detected; complete owner setup to import it");
  } else if (!snapshot.hasUsers) {
    logger.info("no users found; onboarding needed");
  }

  const syncConfig = await getSyncConfig();
  if (syncConfig.enabled) {
    await startSyncScheduler();
  } else {
    stopSyncScheduler();
  }
}

export async function startServer({ port = preferredPort, maxFallbacks = 20, host } = {}) {
  await ensureInitialized();
  let currentPort = Number.isFinite(Number(port)) ? Number(port) : 3000;
  let attempts = 0;

  while (true) {
    try {
      const { server, port: activePort } = await listenOnPort({ port: currentPort, host });
      logger.info("server listening", { port: activePort });
      server.requestTimeout = 60_000;
      server.headersTimeout = 30_000;
      server.keepAliveTimeout = 5_000;
      return { server, port: activePort };
    } catch (error) {
      if (error?.code === "EADDRINUSE" && attempts < maxFallbacks) {
        attempts += 1;
        currentPort += 1;
        logger.warn("port busy, retrying", { port: currentPort - 1, next: currentPort });
        continue;
      }

      throw error;
    }
  }
}

export { app };

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;

export async function shutdown(server) {
  stopSyncScheduler();
  await new Promise((resolve) => {
    const force = setTimeout(resolve, 10_000);
    force.unref();
    server.close(() => {
      clearTimeout(force);
      resolve();
    });
    server.closeIdleConnections?.();
  });
}

if (isDirectRun) {
  process.on("unhandledRejection", (reason) => {
    logger.error("unhandled promise rejection", errorFields(reason));
  });
  process.on("uncaughtException", (error) => {
    logger.error("uncaught exception; exiting", errorFields(error));
    process.exit(1);
  });

  startServer({ port: preferredPort })
    .then(({ server }) => {
      for (const signal of ["SIGINT", "SIGTERM"]) {
        process.once(signal, () => {
          logger.info("shutting down", { signal });
          shutdown(server).then(() => process.exit(0));
        });
      }
    })
    .catch((error) => {
      logger.error("failed to start server", errorFields(error));
      process.exit(1);
    });
}
