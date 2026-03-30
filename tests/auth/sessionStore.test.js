import { expect, test, beforeEach } from "vitest";
import { createSessionStore } from "../../src/auth/sessionStore.js";

let store;
const SESSION_TTL = 30 * 60 * 1000; // 30 min
const MAX_LIFETIME = 8 * 60 * 60 * 1000; // 8 hours

beforeEach(() => {
  store = createSessionStore({ sessionTtlMs: SESSION_TTL, maxLifetimeMs: MAX_LIFETIME });
});

test("createSession returns sessionId and stores it", async () => {
  const { sessionId } = await store.createSession("user-123");
  expect(typeof sessionId).toBe("string");
  expect(sessionId.length).toBe(64); // 32 bytes = 64 hex chars
  
  const session = await store.getSession(sessionId);
  expect(session).not.toBeNull();
  expect(session.userId).toBe("user-123");
});

test("getSession returns null for unknown sessionId", async () => {
  const session = await store.getSession("nonexistent");
  expect(session).toBeNull();
});

test("getSession returns null for expired session (idle timeout)", async () => {
  const fastStore = createSessionStore({ sessionTtlMs: 50, maxLifetimeMs: MAX_LIFETIME });
  const { sessionId } = await fastStore.createSession("user-123");
  
  await new Promise((r) => setTimeout(r, 60));
  
  const session = await fastStore.getSession(sessionId);
  expect(session).toBeNull();
});

test("getSession returns null for expired session (max lifetime)", async () => {
  const fastStore = createSessionStore({ sessionTtlMs: SESSION_TTL, maxLifetimeMs: 50 });
  const { sessionId } = await fastStore.createSession("user-123");
  
  await new Promise((r) => setTimeout(r, 60));
  
  const session = await fastStore.getSession(sessionId);
  expect(session).toBeNull();
});

test("invalidateSession removes session", async () => {
  const { sessionId } = await store.createSession("user-123");
  await store.invalidateSession(sessionId);
  
  const session = await store.getSession(sessionId);
  expect(session).toBeNull();
});

test("invalidateUserSessions removes all sessions for a user", async () => {
  const { sessionId: s1 } = await store.createSession("user-123");
  const { sessionId: s2 } = await store.createSession("user-123");
  const { sessionId: s3 } = await store.createSession("user-456");
  
  await store.invalidateUserSessions("user-123");
  
  expect(await store.getSession(s1)).toBeNull();
  expect(await store.getSession(s2)).toBeNull();
  expect(await store.getSession(s3)).not.toBeNull(); // user-456 still valid
});
