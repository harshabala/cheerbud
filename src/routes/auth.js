import { verifyPin } from "../auth/pin.js";
import { auditLog } from "../auth/auditLog.js";

export function registerAuthRoutes(app, { store, sessionStore, pepper, rateLimiters }) {
  app.post("/api/auth/login", async (req, res) => {
    const { userId, pin } = req.body || {};

    if (!userId || !pin) {
      return res.status(400).json({ error: "userId and pin required" });
    }

    if (!rateLimiters.login(req)) {
      return res.status(429).json({ error: "Too many attempts. Try again later." });
    }

    const user = await store.getUserWithPin(userId);
    if (!user) {
      return res.status(401).json({ error: "Invalid PIN" });
    }

    if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
      return res.status(401).json({ error: "Account temporarily locked" });
    }

    const valid = await verifyPin(pin, user.pinHash, pepper);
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
}
