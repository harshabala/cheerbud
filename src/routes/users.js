import { hashPin, verifyPin } from "../auth/pin.js";
import { auditLog } from "../auth/auditLog.js";

export function registerUserRoutes(app, { store, measureStore, sessionStore, pepper, rateLimiters, requireRateLimit, requireAdmin }) {
  app.get("/api/users", requireRateLimit(rateLimiters.default), requireAdmin, async (req, res) => {
    const users = await store.getUsers();
    res.json({ users });
  });

  app.post("/api/users", requireRateLimit(rateLimiters.createUser), requireAdmin, async (req, res) => {
    const { name, pin } = req.body || {};
    if (!name || !pin) return res.status(400).json({ error: "name and pin required" });

    try {
      const pinHash = await hashPin(pin, pepper);
      const user = await store.createUser({ name, pinHash });
      await auditLog({ type: "USER_CREATED", adminUserId: req.userId, targetUserId: user.id });
      res.status(201).json({ user });
    } catch (err) {
      if (err.message.includes("Maximum")) {
        return res.status(400).json({ error: err.message });
      }
      throw err;
    }
  });

  app.get("/api/users/me", async (req, res) => {
    const user = await store.getUser(req.userId);
    if (!user) return res.status(401).json({ error: "Not authenticated" });

    res.json({ user });
  });

  app.patch("/api/users/me", async (req, res) => {
    const { name, currentPin, newPin } = req.body || {};

    if (newPin) {
      if (!currentPin) return res.status(400).json({ error: "currentPin required to change PIN" });

      const user = await store.getUserWithPin(req.userId);
      const valid = await verifyPin(currentPin, user.pinHash, pepper);
      if (!valid) return res.status(401).json({ error: "Invalid PIN" });

      const newHash = await hashPin(newPin, pepper);
      await store.updateUser(req.userId, { name: name || user.name, pinHash: newHash });
      await sessionStore.invalidateUserSessions(req.userId);
    } else if (name) {
      await store.updateUser(req.userId, { name });
    } else {
      return res.status(400).json({ error: "Nothing to update" });
    }

    const updated = await store.getUser(req.userId);
    res.json({ user: updated });
  });

  app.delete("/api/users/:id", requireRateLimit(rateLimiters.patchUser), requireAdmin, async (req, res) => {
    const targetId = req.params.id;
    if (targetId === req.userId) {
      return res.status(400).json({ error: "Cannot delete yourself" });
    }

    await sessionStore.invalidateUserSessions(targetId);
    await store.deleteUser(targetId);
    measureStore?.deleteUserData(targetId);
    await auditLog({ type: "USER_DELETED", adminUserId: req.userId, targetUserId: targetId });
    res.json({ ok: true });
  });

  app.patch("/api/users/:id", requireRateLimit(rateLimiters.patchUser), requireAdmin, async (req, res) => {
    const targetId = req.params.id;
    const { name, pin } = req.body || {};
    const updates = {};
    if (name) updates.name = name;
    if (pin) updates.pinHash = await hashPin(pin, pepper);

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: "Nothing to update" });
    }

    const updated = await store.updateUser(targetId, updates);
    if (pin) await sessionStore.invalidateUserSessions(targetId);

    res.json({ user: updated });
  });
}
