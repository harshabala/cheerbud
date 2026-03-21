import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

import dotenv from "dotenv";
import express from "express";
import multer from "multer";

import { getState, addReport, updateIntegration } from "./store/dataStore.js";
import {
  fetchGoogleFitSummary,
  buildAuthUrl,
  exchangeAuthCode,
  getValidAccessToken,
  loadTokens,
  saveTokens,
  deleteTokens
} from "./services/googleFitService.js";
import { validateAndNormalizeIngest } from "./services/appleHealthService.js";
import { logger } from "./utils/logger.js";
import { catchAsync } from "./utils/catchAsync.js";
import { validateEnv } from "./utils/validateEnv.js";
import { helmetMiddleware, corsMiddleware, apiLimiter, authLimiter } from "./middleware/security.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, "../public");
const uploadsDir = path.resolve(__dirname, "../uploads");

await fs.mkdir(uploadsDir, { recursive: true });

const app = express();

app.use(helmetMiddleware);
app.use(corsMiddleware());

let pendingOAuthState = null;
const preferredPort = Number(process.env.PORT || 3000);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/uploads", express.static(uploadsDir));
app.use(express.static(publicDir));

app.use("/api/", apiLimiter);
app.use("/api/integrations/google-fit/auth", authLimiter);
app.use("/api/integrations/google-fit/callback", authLimiter);

app.use("/api/", (req, _res, next) => {
  logger.info("API request", { method: req.method, path: req.path });
  next();
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const safeName = crypto.randomUUID();
    cb(null, `${safeName}${extension}`);
  }
});

const upload = multer({
  storage,
  fileFilter: (_req, file, cb) => {
    const allowedTypes = [
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/heic",
      "image/heif"
    ];

    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
      return;
    }

    cb(new Error("Only PDF and image files are allowed."));
  },
  limits: {
    fileSize: 15 * 1024 * 1024
  }
});

function buildDashboard(state) {
  const googleData = state.integrations.googleFit?.data || {};
  const appleData = state.integrations.appleHealth?.data || {};

  const steps7d = Number(googleData.totals?.steps7d || 0) + Number(appleData.totals?.steps7d || 0);
  const calories7d = Number(googleData.totals?.calories7d || 0) + Number(appleData.totals?.calories7d || 0);
  const sleepAvgHours = Number(appleData.totals?.sleepAvgHours || 0);

  const trend = Array.isArray(googleData.trend) && googleData.trend.length > 0
    ? googleData.trend
    : Array.isArray(appleData.trend) && appleData.trend.length > 0
      ? appleData.trend
      : [];

  return {
    summary: {
      reportsUploaded: state.reports.length,
      steps7d,
      calories7d,
      sleepAvgHours,
      lastReportUploadedAt: state.reports[0]?.uploadedAt || null
    },
    trend,
    integrations: state.integrations,
    reports: state.reports.slice(0, 8)
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ success: true, data: { status: "ok", timestamp: new Date().toISOString() } });
});

app.get("/api/dashboard", catchAsync(async (_req, res) => {
  const state = await getState();
  res.json({ success: true, data: buildDashboard(state) });
}));

app.get("/api/reports", catchAsync(async (_req, res) => {
  const state = await getState();
  res.json({ success: true, data: { reports: state.reports } });
}));

app.post("/api/reports/upload", upload.single("report"), catchAsync(async (req, res) => {
  if (!req.file) {
    res.status(400).json({ success: false, error: "No report file uploaded." });
    return;
  }

  const notes = req.body.notes || "";
  if (/<[^>]*>/.test(notes)) {
    res.status(400).json({ success: false, error: "Notes must not contain HTML." });
    return;
  }

  const report = {
    id: crypto.randomUUID(),
    originalName: req.file.originalname,
    storedName: req.file.filename,
    mimeType: req.file.mimetype,
    size: req.file.size,
    notes,
    uploadedAt: new Date().toISOString(),
    path: `/uploads/${req.file.filename}`
  };

  await addReport(report);
  res.status(201).json({ success: true, data: { report } });
}));

app.get("/api/integrations/google-fit/auth", (_req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/api/integrations/google-fit/callback";

  if (!clientId) {
    res.status(500).json({ success: false, error: "GOOGLE_CLIENT_ID not configured." });
    return;
  }

  pendingOAuthState = crypto.randomUUID();
  const url = buildAuthUrl({ clientId, redirectUri, state: pendingOAuthState });
  res.redirect(url);
});

app.get("/api/integrations/google-fit/callback", async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    res.redirect(`/?googleFitError=${encodeURIComponent(error)}`);
    return;
  }

  if (!state || state !== pendingOAuthState) {
    res.redirect("/?googleFitError=invalid_state");
    return;
  }
  pendingOAuthState = null;

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/api/integrations/google-fit/callback";

  try {
    const tokens = await exchangeAuthCode({ code, clientId, clientSecret, redirectUri });
    await saveTokens(tokens);

    let data = {};
    try {
      data = await fetchGoogleFitSummary({ accessToken: tokens.accessToken });
    } catch {
      // Initial fetch failed — connection is still valid, data will be empty
    }

    await updateIntegration("googleFit", {
      connected: true,
      lastSync: new Date().toISOString(),
      data
    });

    res.redirect("/?googleFitConnected=1");
  } catch {
    res.redirect("/?googleFitError=token_exchange_failed");
  }
});

app.post("/api/integrations/google-fit/sync", catchAsync(async (_req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  const accessToken = await getValidAccessToken({ clientId, clientSecret });
  if (!accessToken) {
    res.status(400).json({ success: false, error: "Google Fit not connected. Please connect first." });
    return;
  }

  const data = await fetchGoogleFitSummary({ accessToken });

  const integrationState = await updateIntegration("googleFit", {
    connected: true,
    lastSync: new Date().toISOString(),
    data
  });

  res.json({ success: true, data: { integration: integrationState } });
}));

app.post("/api/integrations/google-fit/disconnect", catchAsync(async (_req, res) => {
  await deleteTokens();
  await updateIntegration("googleFit", {
    connected: false,
    lastSync: null,
    data: {}
  });
  res.json({ success: true, data: {} });
}));

app.post("/api/integrations/apple-health/ingest", catchAsync(async (req, res) => {
  const expectedKey = process.env.APPLE_HEALTH_INGEST_KEY;
  if (expectedKey && req.headers["x-api-key"] !== expectedKey) {
    res.status(401).json({ success: false, error: "Invalid API key" });
    return;
  }

  const result = validateAndNormalizeIngest(req.body);
  if (!result.valid) {
    res.status(400).json({ success: false, error: result.errors.join("; ") });
    return;
  }

  const integrationState = await updateIntegration("appleHealth", {
    connected: true,
    lastSync: new Date().toISOString(),
    data: result.data
  });

  res.status(201).json({ success: true, data: { integration: integrationState } });
}));

app.get("*", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

// Error handler — MUST be after all routes
app.use((error, _req, res, _next) => {
  logger.error("Unhandled error", { message: error.message, stack: error.stack });

  if (error instanceof multer.MulterError) {
    res.status(400).json({ success: false, error: error.message });
    return;
  }

  const statusCode = error.statusCode || 500;
  const message = statusCode === 500 ? "Internal server error" : (error.message || "Unexpected error");
  res.status(statusCode).json({ success: false, error: message });
});

function startServer(port, maxFallbacks = 20) {
  let currentPort = Number.isFinite(port) ? port : 3000;
  let attempts = 0;

  const listen = () => {
    const server = app.listen(currentPort, () => {
      logger.info(`Health app running on http://localhost:${currentPort}`);
    });

    server.once("error", (error) => {
      if (error?.code === "EADDRINUSE" && attempts < maxFallbacks) {
        attempts += 1;
        currentPort += 1;
        logger.warn(`Port ${currentPort - 1} is busy, retrying on ${currentPort}...`);
        listen();
        return;
      }

      logger.error(`Failed to start server: ${error.message}`);
      process.exit(1);
    });
  };

  listen();
}

validateEnv();
startServer(preferredPort);
