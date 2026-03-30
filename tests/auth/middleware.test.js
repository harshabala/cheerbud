import { expect, test, vi } from "vitest";

test("requireSession returns 401 if no session header", async () => {
  const { createRequireSession } = await import("../../src/auth/middleware.js");
  
  const mockGetSessionStore = () => ({
    getSession: async () => null
  });
  const requireSession = createRequireSession(mockGetSessionStore);
  
  const req = { headers: {} };
  const res = { status: vi.fn(() => res), json: vi.fn() };
  const next = vi.fn();
  
  await requireSession(req, res, next);
  
  expect(res.status).toHaveBeenCalledWith(401);
  expect(res.json).toHaveBeenCalledWith({ error: "Not authenticated" });
  expect(next).not.toHaveBeenCalled();
});

test("requireSession returns 401 if session not found", async () => {
  const { createRequireSession } = await import("../../src/auth/middleware.js");
  
  const mockGetSessionStore = () => ({
    getSession: async () => null
  });
  const requireSession = createRequireSession(mockGetSessionStore);
  
  const req = { headers: { "x-session-id": "nonexistent" } };
  const res = { status: vi.fn(() => res), json: vi.fn() };
  const next = vi.fn();
  
  await requireSession(req, res, next);
  
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
});

test("requireSession calls next and attaches userId if valid", async () => {
  const { createRequireSession } = await import("../../src/auth/middleware.js");
  
  const mockGetSessionStore = () => ({
    getSession: async (id) => id === "valid-session" ? { userId: "user-123", createdAt: Date.now(), lastSeenAt: Date.now() } : null
  });
  const requireSession = createRequireSession(mockGetSessionStore);
  
  const req = { headers: { "x-session-id": "valid-session" } };
  const res = {};
  const next = vi.fn();
  
  await requireSession(req, res, next);
  
  expect(next).toHaveBeenCalled();
  expect(req.userId).toBe("user-123");
  expect(req.sessionId).toBe("valid-session");
});

test("requireAdmin returns 403 if user is not admin", async () => {
  const { createRequireAdmin } = await import("../../src/auth/middleware.js");
  
  const mockGetUser = async (userId) => ({ id: userId, name: "Test", isAdmin: false });
  const requireAdmin = createRequireAdmin(mockGetUser);
  
  const req = { userId: "user-123" };
  const res = { status: vi.fn(() => res), json: vi.fn() };
  const next = vi.fn();
  
  await requireAdmin(req, res, next);
  
  expect(res.status).toHaveBeenCalledWith(403);
  expect(res.json).toHaveBeenCalledWith({ error: "Admin access required" });
  expect(next).not.toHaveBeenCalled();
});

test("requireAdmin calls next if user is admin", async () => {
  const { createRequireAdmin } = await import("../../src/auth/middleware.js");
  
  const mockGetUser = async (userId) => ({ id: userId, name: "Admin", isAdmin: true });
  const requireAdmin = createRequireAdmin(mockGetUser);
  
  const req = { userId: "admin-123" };
  const res = {};
  const next = vi.fn();
  
  await requireAdmin(req, res, next);
  
  expect(next).toHaveBeenCalled();
});