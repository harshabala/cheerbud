import { randomBytes } from "node:crypto";

export function createSessionStore({ sessionTtlMs = 30 * 60 * 1000, maxLifetimeMs = 8 * 60 * 60 * 1000 } = {}) {
  const sessions = new Map();

  async function createSession(userId) {
    const sessionId = randomBytes(32).toString("hex");
    const now = Date.now();
    sessions.set(sessionId, {
      userId,
      createdAt: now,
      lastSeenAt: now
    });
    return { sessionId };
  }

  async function getSession(sessionId) {
    const session = sessions.get(sessionId);
    if (!session) return null;

    const now = Date.now();
    if (now - session.lastSeenAt > sessionTtlMs) {
      sessions.delete(sessionId);
      return null;
    }
    if (now - session.createdAt > maxLifetimeMs) {
      sessions.delete(sessionId);
      return null;
    }

    session.lastSeenAt = now;
    return session;
  }

  async function invalidateSession(sessionId) {
    sessions.delete(sessionId);
  }

  async function invalidateUserSessions(userId) {
    for (const [id, session] of sessions) {
      if (session.userId === userId) {
        sessions.delete(id);
      }
    }
  }

  async function invalidateAll() {
    sessions.clear();
  }

  return { invalidateAll, createSession, getSession, invalidateSession, invalidateUserSessions };
}
