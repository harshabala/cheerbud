import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import os from "node:os";

import dotenv from "dotenv";
import express from "express";

import { createSessionStore } from "./auth/sessionStore.js";
import { createRequireSession, createRequireAdmin } from "./auth/middleware.js";
import { createRateLimiter } from "./auth/rateLimit.js";
import { createDataStore } from "./store/dataStore.js";
import { migrateLegacyStorage } from "./store/migrateLegacyStorage.js";
import { createSetupState } from "./setupState.js";
import { createSyncScheduler } from "./syncScheduler.js";
import { apiNotFound, errorHandler, requireRateLimit, securityHeaders } from "./http/middleware.js";
import { registerSetupRoutes } from "./routes/setup.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerUserRoutes } from "./routes/users.js";
import { registerReportRoutes } from "./routes/reports.js";
import { registerIntegrationRoutes } from "./routes/integrations.js";
import { registerInsightRoutes } from "./routes/insights.js";
import { registerSyncRoutes } from "./routes/sync.js";
import { registerMeasureRoutes } from "./routes/measures.js";
import { registerProfileRoutes } from "./routes/profiles.js";
import { registerEventRoutes } from "./routes/events.js";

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

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;

let store;
try {
  store = createDataStore({ storageDir: configuredStorageDir, uploadsDir });
} catch (error) {
  // The most likely cause is a runtime without node:sqlite; the message says what to do.
  console.error(`[startup] ${error.message}`);
  if (isDirectRun) process.exit(1);
  throw error;
}
// Observation API (user id in, records file keyed by opaque subject id).
const measureStore = store.measures;

const setupState = createSetupState(path.join(configuredStorageDir, "app-state.json"), { store });
const syncScheduler = createSyncScheduler({
  store,
  configFile: path.join(configuredStorageDir, "sync-config.json"),
  intervalMs: Number(process.env.CHEERBUD_SYNC_INTERVAL_MS || 5 * 60 * 1000)
});

const PEPPER = process.env.CHEERBUD_PEPPER || "dev-pepper-change-in-production-32chars!";
const sessionStore = createSessionStore();
const requireSession = createRequireSession(() => sessionStore);
const requireAdmin = createRequireAdmin((userId) => store.getUser(userId));

const rateLimiters = {
  createUser: createRateLimiter({ windowMs: 60_000, maxHits: 5, keyFn: req => req.ip }),
  patchUser: createRateLimiter({ windowMs: 60_000, maxHits: 10, keyFn: req => req.ip }),
  default: createRateLimiter({ windowMs: 60_000, maxHits: 100, keyFn: req => req.headers["x-session-id"] || req.ip }),
  login: createRateLimiter({ windowMs: 60_000, maxHits: 10, keyFn: req => req.ip || "unknown" }),
};

// Everything a route module may depend on; route modules import nothing stateful themselves.
const ctx = {
  store,
  measureStore,
  sessionStore,
  setupState,
  syncScheduler,
  pepper: PEPPER,
  uploadsDir,
  ocrCacheDir,
  rateLimiters,
  requireRateLimit,
  requireSession,
  requireAdmin
};

const app = express();
const preferredPort = Number(process.env.PORT || 3000);
// Health data stays on this machine unless HOST is set explicitly (e.g. 0.0.0.0 for LAN access).
const defaultHost = process.env.HOST || "127.0.0.1";

let initPromise = null;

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
app.use(securityHeaders);
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

registerSetupRoutes(app, ctx);
registerAuthRoutes(app, ctx);

app.use(express.static(publicDir));

app.use(
  ["/api/dashboard", "/api/reports", "/api/users", "/api/insights", "/api/sync", "/api/export", "/api/import", "/api/integrations", "/api/measures", "/api/changes", "/api/storage", "/api/profiles", "/api/timeline-events"],
  requireSession
);

registerReportRoutes(app, ctx);
registerIntegrationRoutes(app, ctx);
registerUserRoutes(app, ctx);
registerInsightRoutes(app, ctx);
registerSyncRoutes(app, ctx);
registerMeasureRoutes(app, ctx);
registerProfileRoutes(app, ctx);
registerEventRoutes(app, ctx);

app.use("/api", apiNotFound);
app.use(errorHandler);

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
  const snapshot = await setupState.getSetupSnapshot();

  if (snapshot.hasLegacyData) {
    console.log("[init] Legacy v1 data detected — complete owner setup to import it.");
  } else if (!snapshot.hasUsers) {
    console.log("[init] No users found — onboarding needed");
  }

  try {
    const result = await migrateLegacyStorage({ storageDir: configuredStorageDir, store });
    if (result.status === "ok") {
      console.log(`[init] Moved ${result.users} user(s), ${result.reports} report(s) and ${result.observations + result.copiedObservations} value(s) into identity.db and records.db. Originals are untouched; copies are in backups/pre-split/.`);
    }
  } catch (error) {
    console.error(`[init] Moving the old JSON data into the new stores failed: ${error.message}`);
    throw error;
  }

  const orphans = await store.getOrphans();
  if (orphans.length) {
    console.warn(`[init] ${orphans.length} record set(s) in records.db belong to no user in identity.db. They are hidden and left untouched (subject ids: ${orphans.map((o) => o.subjectId).join(", ")}).`);
  }

  await syncScheduler.start();
}

export async function startServer({ port = preferredPort, maxFallbacks = 20, host = defaultHost } = {}) {
  await ensureInitialized();
  let currentPort = Number.isFinite(Number(port)) ? Number(port) : 3000;
  let attempts = 0;

  while (true) {
    try {
      const { server, port: activePort } = await listenOnPort({ port: currentPort, host });
      server.on("close", () => {
        syncScheduler.stop();
        store.close();
      });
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

if (isDirectRun) {
  startServer({ port: preferredPort }).catch((error) => {
    console.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  });
}
