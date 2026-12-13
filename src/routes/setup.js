import { hashPin } from "../auth/pin.js";
import { auditLog } from "../auth/auditLog.js";

export function registerSetupRoutes(app, { store, setupState, pepper, rateLimiters, requireRateLimit }) {
  app.get("/api/setup/status", async (_req, res) => {
    const snapshot = await setupState.getSetupSnapshot();
    res.json({
      hasUsers: snapshot.hasUsers,
      hasLegacyData: snapshot.hasLegacyData
    });
  });

  app.post("/api/setup/owner", requireRateLimit(rateLimiters.createUser), async (req, res) => {
    const snapshot = await setupState.getSetupSnapshot();
    if (snapshot.hasUsers) {
      return res.status(409).json({ error: "Setup already completed" });
    }

    const { name, pin } = req.body || {};
    if (!name || !pin) {
      return res.status(400).json({ error: "name and pin required" });
    }

    const pinHash = await hashPin(pin, pepper);
    const legacyState = snapshot.hasLegacyData ? await setupState.readRawStateFile() : null;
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
    const snapshot = await setupState.getSetupSnapshot();
    // Unauthenticated: send only what the login picker needs.
    res.json({ users: snapshot.users.map(({ id, name, isAdmin }) => ({ id, name, isAdmin })) });
  });
}
