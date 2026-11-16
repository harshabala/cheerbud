import { reconcileState } from "../store/migrateJsonToDb.js";
import { auditLog } from "../auth/auditLog.js";
import { isV2State } from "../setupState.js";
import { detectICloudDrivePath, getSyncPath, readRemoteState } from "../services/syncService.js";

export function registerSyncRoutes(app, { store, measureStore, syncScheduler, rateLimiters, requireRateLimit, requireAdmin }) {
  app.get("/api/sync/status", async (req, res) => {
    const config = await syncScheduler.getConfig();
    const syncDir = await getSyncPath({ syncProvider: config.provider });
    const remote = syncDir ? await readRemoteState(syncDir) : null;

    res.json({
      enabled: config.enabled,
      provider: config.provider,
      iCloudAvailable: !!detectICloudDrivePath(),
      lastSyncedAt: remote?.modifiedAt || null
    });
  });

  app.patch("/api/sync/settings", requireAdmin, async (req, res) => {
    const { enabled, provider } = req.body || {};
    const config = await syncScheduler.getConfig();
    if (typeof enabled === "boolean") config.enabled = enabled;
    if (provider) config.provider = provider;

    await syncScheduler.saveConfig(config);

    if (config.enabled) {
      syncScheduler.start().catch((err) => console.warn("[sync] Failed to start:", err.message));
    } else {
      syncScheduler.stop();
    }

    res.json({ config });
  });

  app.post("/api/sync/trigger", requireRateLimit(rateLimiters.default), async (req, res) => {
    const config = await syncScheduler.getConfig();
    if (!config.enabled) {
      return res.status(400).json({ error: "Sync is not enabled" });
    }

    const syncDir = await getSyncPath({ syncProvider: config.provider });
    if (!syncDir) {
      return res.status(400).json({ error: "iCloud Drive not available on this device" });
    }

    const result = await syncScheduler.runCycle(syncDir);

    res.json({
      action: result.action,
      timestamp: new Date().toISOString()
    });
  });

  app.get("/api/export", requireRateLimit(rateLimiters.default), requireAdmin, async (req, res) => {
    const state = await store.getState();

    await auditLog({ type: "EXPORT", adminUserId: req.userId });

    res.json(state);
  });

  app.post("/api/import", requireRateLimit(rateLimiters.patchUser), requireAdmin, async (req, res) => {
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
    if (measureStore) reconcileState(measureStore, state, { prune: true });

    await auditLog({ type: "IMPORT", adminUserId: req.userId });

    res.json({ ok: true });
  });
}
