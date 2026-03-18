import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

import dotenv from "dotenv";
import express from "express";
import multer from "multer";

import { getState, addReport, updateIntegration } from "./store/dataStore.js";
import { fetchGoogleFitSummary } from "./services/googleFitService.js";
import { fetchAppleHealthSummary } from "./services/appleHealthService.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, "../public");
const uploadsDir = path.resolve(__dirname, "../uploads");

await fs.mkdir(uploadsDir, { recursive: true });

const app = express();
const preferredPort = Number(process.env.PORT || 3000);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/uploads", express.static(uploadsDir));
app.use(express.static(publicDir));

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
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.get("/api/dashboard", async (_req, res) => {
  const state = await getState();
  res.json(buildDashboard(state));
});

app.get("/api/reports", async (_req, res) => {
  const state = await getState();
  res.json({ reports: state.reports });
});

app.post("/api/reports/upload", upload.single("report"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "No report file uploaded." });
    return;
  }

  const report = {
    id: crypto.randomUUID(),
    originalName: req.file.originalname,
    storedName: req.file.filename,
    mimeType: req.file.mimetype,
    size: req.file.size,
    notes: req.body.notes || "",
    uploadedAt: new Date().toISOString(),
    path: `/uploads/${req.file.filename}`
  };

  await addReport(report);
  res.status(201).json({ report });
});

app.post("/api/integrations/google-fit/sync", async (req, res) => {
  try {
    const accessToken = req.body.accessToken || process.env.GOOGLE_FIT_ACCESS_TOKEN;
    const data = await fetchGoogleFitSummary({ accessToken });

    const integrationState = await updateIntegration("googleFit", {
      connected: true,
      lastSync: new Date().toISOString(),
      data
    });

    res.json({ integration: integrationState });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/integrations/apple-health/sync", async (req, res) => {
  try {
    const bridgeUrl = req.body.bridgeUrl || process.env.APPLE_HEALTH_BRIDGE_URL;
    const apiKey = req.body.apiKey || process.env.APPLE_HEALTH_BRIDGE_KEY;

    const data = await fetchAppleHealthSummary({ bridgeUrl, apiKey });

    const integrationState = await updateIntegration("appleHealth", {
      connected: true,
      lastSync: new Date().toISOString(),
      data
    });

    res.json({ integration: integrationState });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    res.status(400).json({ error: error.message });
    return;
  }

  res.status(400).json({ error: error.message || "Unexpected error" });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

function startServer(port, maxFallbacks = 20) {
  let currentPort = Number.isFinite(port) ? port : 3000;
  let attempts = 0;

  const listen = () => {
    const server = app.listen(currentPort, () => {
      console.log(`Health app running on http://localhost:${currentPort}`);
    });

    server.once("error", (error) => {
      if (error?.code === "EADDRINUSE" && attempts < maxFallbacks) {
        attempts += 1;
        currentPort += 1;
        console.warn(`Port ${currentPort - 1} is busy, retrying on ${currentPort}...`);
        listen();
        return;
      }

      console.error(`Failed to start server: ${error.message}`);
      process.exit(1);
    });
  };

  listen();
}

startServer(preferredPort);
