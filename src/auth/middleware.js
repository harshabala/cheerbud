export function createRequireSession(getSessionStoreFn) {
  return async function requireSession(req, res, next) {
    const sessionId = req.headers["x-session-id"];
    if (!sessionId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const store = getSessionStoreFn();
    const session = await store.getSession(sessionId);
    if (!session) {
      return res.status(401).json({ error: "Session expired" });
    }

    req.userId = session.userId;
    req.sessionId = sessionId;
    next();
  };
}

export function createRequireAdmin(getUserFn) {
  return async function requireAdmin(req, res, next) {
    const user = await getUserFn(req.userId);
    if (!user || !user.isAdmin) {
      return res.status(403).json({ error: "Admin access required" });
    }
    next();
  };
}