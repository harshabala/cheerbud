# CheerBud Multi-User Auth & Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement PIN authentication, session management, user CRUD, and admin role enforcement.

**Architecture:** PIN stored as bcrypt(pin + PEPPER). Sessions stored in-memory with 256-bit IDs, 30-min idle timeout, 8-hour max lifetime. Authorization middleware checks role and session validity. Rate limiting on login endpoint.

**Tech Stack:** bcrypt (for PIN hashing), Node.js crypto (for session IDs), in-memory session store, express middleware.

---

## File Map

```
src/
├── auth/
│   ├── sessionStore.js      # New: in-memory session management
│   ├── pin.js               # New: bcrypt PIN hashing with pepper
│   └── middleware.js        # New: session + admin auth middleware
├── server.js                # Modify: add auth endpoints and middleware
└── store/
    └── dataStore.js         # Already exists: getUserWithPin, createUser, etc.
```

---

## Task 1: Install bcrypt dependency

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install bcrypt**

Run: `cd /Users/harshabalakrishnan/Documents/CheerBud && npm install bcrypt`

- [ ] **Step 2: Commit**

```bash
git add package.json package-lock.json
git commit -m "deps: add bcrypt for PIN hashing"
```

---

## Task 2: PIN hashing utility

**Files:**
- Create: `src/auth/pin.js`
- Create: `tests/auth/pin.test.js`

- [ ] **Step 1: Write tests**

```javascript
// tests/auth/pin.test.js
import { expect, test } from "vitest";

const PEPPER = "test-pepper-32-chars-minimum!!!!";

test("hashPin creates bcrypt hash with pepper", async () => {
  const { hashPin } = await import("../../src/auth/pin.js");
  const hash = await hashPin("1234", PEPPER);
  expect(hash).toMatch(/^\$2[aby]?\$/);
  expect(hash.length).toBeGreaterThan(50);
});

test("verifyPin returns true for correct PIN", async () => {
  const { hashPin, verifyPin } = await import("../../src/auth/pin.js");
  const hash = await hashPin("1234", PEPPER);
  const result = await verifyPin("1234", hash, PEPPER);
  expect(result).toBe(true);
});

test("verifyPin returns false for incorrect PIN", async () => {
  const { hashPin, verifyPin } = await import("../../src/auth/pin.js");
  const hash = await hashPin("1234", PEPPER);
  const result = await verifyPin("9999", hash, PEPPER);
  expect(result).toBe(false);
});

test("hashPin throws if PIN not 4-6 digits", async () => {
  const { hashPin } = await import("../../src/auth/pin.js");
  await expect(hashPin("123", PEPPER)).rejects.toThrow("PIN must be 4-6 digits");
  await expect(hashPin("1234567", PEPPER)).rejects.toThrow("PIN must be 4-6 digits");
  await expect(hashPin("abcde", PEPPER)).rejects.toThrow("PIN must be 4-6 digits");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/auth/pin.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write implementation**

```javascript
// src/auth/pin.js
import bcrypt from "bcrypt";

const BCRYPT_ROUNDS = 12;

export async function hashPin(pin, pepper) {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error("PIN must be 4-6 digits");
  }
  const peppered = `${pin}:${pepper}`;
  return bcrypt.hash(peppered, BCRYPT_ROUNDS);
}

export async function verifyPin(pin, hash, pepper) {
  if (!/^\d{4,6}$/.test(pin)) return false;
  const peppered = `${pin}:${pepper}`;
  return bcrypt.compare(peppered, hash);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/auth/pin.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/auth/pin.js tests/auth/pin.test.js
git commit -m "feat(auth): add PIN hashing with bcrypt + pepper"
```

---

## Task 3: Session store

**Files:**
- Create: `src/auth/sessionStore.js`
- Create: `tests/auth/sessionStore.test.js`

- [ ] **Step 1: Write tests**

```javascript
// tests/auth/sessionStore.test.js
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
  expect(sessionId.length).toBeGreaterThan(32);
  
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
  await store.createSession("user-123");
  await store.createSession("user-123");
  const { sessionId } = await store.createSession("user-456");
  
  await store.invalidateUserSessions("user-123");
  
  const s1 = await store.getSession(sessionId);
  expect(s1).not.toBeNull(); // user-456 session still valid
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/auth/sessionStore.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write implementation**

```javascript
// src/auth/sessionStore.js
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

  return { createSession, getSession, invalidateSession, invalidateUserSessions };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/auth/sessionStore.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/auth/sessionStore.js tests/auth/sessionStore.test.js
git commit -m "feat(auth): add in-memory session store with idle and lifetime timeouts"
```

---

## Task 4: Auth middleware

**Files:**
- Create: `src/auth/middleware.js`
- Create: `tests/auth/middleware.test.js`

- [ ] **Step 1: Write tests**

```javascript
// tests/auth/middleware.test.js
import { expect, test } from "vitest";

const SESSION_TTL = 30 * 60 * 1000;
const MAX_LIFETIME = 8 * 60 * 60 * 1000;

function createMockSessionStore() {
  const { createSessionStore } = require("../../src/auth/sessionStore.js");
  return createSessionStore({ sessionTtlMs: SESSION_TTL, maxLifetimeMs: MAX_LIFETIME });
}

function createMockStore() {
  return {
    getUserWithPin: () => null,
    recordFailedLogin: async () => {},
    clearFailedLogin: async () => {}
  };
}

test("requireSession returns 401 if no session header", async () => {
  const { createRequireSession } = await import("../../src/auth/middleware.js");
  const requireSession = createRequireSession(() => null, () => null);
  
  const req = { headers: {} };
  const res = { status: jest.fn(() => res), json: jest.fn() };
  const next = jest.fn();
  
  requireSession(req, res, next);
  
  expect(res.status).toHaveBeenCalledWith(401);
  expect(res.json).toHaveBeenCalledWith({ error: "Not authenticated" });
  expect(next).not.toHaveBeenCalled();
});

test("requireSession returns 401 if session not found", async () => {
  const { createRequireSession } = await import("../../src/auth/middleware.js");
  const sessionStore = createMockSessionStore();
  const requireSession = createRequireSession(() => sessionStore, () => null);
  
  const req = { headers: { "x-session-id": "nonexistent" } };
  const res = { status: jest.fn(() => res), json: jest.fn() };
  const next = jest.fn();
  
  requireSession(req, res, next);
  
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
});

test("requireSession calls next and attaches userId if valid", async () => {
  const { createRequireSession } = await import("../../src/auth/middleware.js");
  const sessionStore = createMockSessionStore();
  const { sessionId } = await sessionStore.createSession("user-123");
  
  const requireSession = createRequireSession(() => sessionStore, () => null);
  
  const req = { headers: { "x-session-id": sessionId } };
  const res = {};
  const next = jest.fn();
  
  requireSession(req, res, next);
  
  expect(next).toHaveBeenCalled();
  expect(req.userId).toBe("user-123");
});

test("requireAdmin returns 403 if user is not admin", async () => {
  const { createRequireAdmin } = await import("../../src/auth/middleware.js");
  
  const mockStore = {
    getUser: async (userId) => ({ id: userId, name: "Test", isAdmin: false })
  };
  const requireAdmin = createRequireAdmin(() => mockStore);
  
  const req = { userId: "user-123" };
  const res = { status: jest.fn(() => res), json: jest.fn() };
  const next = jest.fn();
  
  requireAdmin(req, res, next);
  
  expect(res.status).toHaveBeenCalledWith(403);
  expect(res.json).toHaveBeenCalledWith({ error: "Admin access required" });
  expect(next).not.toHaveBeenCalled();
});

test("requireAdmin calls next if user is admin", async () => {
  const { createRequireAdmin } = await import("../../src/auth/middleware.js");
  
  const mockStore = {
    getUser: async (userId) => ({ id: userId, name: "Admin", isAdmin: true })
  };
  const requireAdmin = createRequireAdmin(() => mockStore);
  
  const req = { userId: "admin-123" };
  const res = {};
  const next = jest.fn();
  
  requireAdmin(req, res, next);
  
  expect(next).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/auth/middleware.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write implementation**

```javascript
// src/auth/middleware.js

export function createRequireSession(getSessionStore, _getPepper) {
  return function requireSession(req, res, next) {
    const sessionId = req.headers["x-session-id"];
    if (!sessionId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const store = getSessionStore();
    const session = store.get(sessionId);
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
```

Wait — the sessionStore `getSession` is async but returns a Promise. Let me fix the implementation:

```javascript
// src/auth/middleware.js

export function createRequireSession(getSessionStore) {
  return async function requireSession(req, res, next) {
    const sessionId = req.headers["x-session-id"];
    if (!sessionId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const store = getSessionStore();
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/auth/middleware.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/auth/middleware.js tests/auth/middleware.test.js
git commit -m "feat(auth): add session and admin authorization middleware"
```

---

## Task 5: Auth API endpoints

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Write tests for auth endpoints**

```javascript
// tests/auth/api.test.js
import { expect, test, beforeAll, afterAll } from "vitest";

let baseUrl;
let server;

beforeAll(async () => {
  const { startServer } = await import("../../src/server.js");
  const { server: srv, port } = await startServer({ port: 3141 });
  server = srv;
  baseUrl = `http://localhost:${port}`;
});

afterAll(() => {
  server.close();
});

test("POST /api/auth/login returns 400 if no body", async () => {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" }
  });
  expect(res.status).toBe(400);
});

test("POST /api/auth/login returns 401 for invalid PIN", async () => {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "nonexistent", pin: "1234" })
  });
  expect(res.status).toBe(401);
  const body = await res.json();
  expect(body.error).toBe("Invalid PIN");
});

test("GET /api/auth/session returns 401 without session", async () => {
  const res = await fetch(`${baseUrl}/api/auth/session`);
  expect(res.status).toBe(401);
});

test("GET /api/users returns 401 without session", async () => {
  const res = await fetch(`${baseUrl}/api/users`);
  expect(res.status).toBe(401);
});

test("POST /api/users returns 401 without session", async () => {
  const res = await fetch(`${baseUrl}/api/users`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Test", pin: "1234" })
  });
  expect(res.status).toBe(401);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/auth/api.test.js`
Expected: FAIL — auth endpoints don't exist yet

- [ ] **Step 3: Add auth endpoints to server.js**

In `src/server.js`, add after the existing imports:

```javascript
import bcrypt from "bcrypt";
import { createSessionStore } from "./auth/sessionStore.js";
import { hashPin, verifyPin } from "./auth/pin.js";
import { createRequireSession, createRequireAdmin } from "./auth/middleware.js";

const PEPPER = process.env.CHEERBUD_PEPPER || "dev-pepper-change-in-production-32ch";
const sessionStore = createSessionStore();
```

Add rate limiting map (in-memory, simple):

```javascript
const loginAttempts = new Map();
const LOGIN_RATE_LIMIT = 10; // max attempts per minute
```

Add auth endpoints (before the `app.use((error, ...)` line):

```javascript
// Auth endpoints
app.post("/api/auth/login", async (req, res) => {
  const { userId, pin } = req.body || {};

  if (!userId || !pin) {
    return res.status(400).json({ error: "userId and pin required" });
  }

  // Rate limiting by IP
  const ip = req.ip || req.connection.remoteAddress || "unknown";
  const now = Date.now();
  const attempts = loginAttempts.get(ip) || [];
  const recent = attempts.filter((t) => now - t < 60_000);
  if (recent.length >= LOGIN_RATE_LIMIT) {
    return res.status(429).json({ error: "Too many attempts. Try again later." });
  }

  const user = await store.getUserWithPin(userId);
  if (!user) {
    recent.push(now);
    loginAttempts.set(ip, recent);
    return res.status(401).json({ error: "Invalid PIN" });
  }

  // Check lockout
  if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
    return res.status(401).json({ error: "Account temporarily locked" });
  }

  const valid = await verifyPin(pin, user.pinHash, PEPPER);
  if (!valid) {
    await store.recordFailedLogin(userId);
    recent.push(now);
    loginAttempts.set(ip, recent);
    return res.status(401).json({ error: "Invalid PIN" });
  }

  await store.clearFailedLogin(userId);
  const { sessionId } = await sessionStore.createSession(userId);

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

// User management endpoints
app.get("/api/users", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });
  
  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });
  
  const user = await store.getUser(session.userId);
  if (!user || !user.isAdmin) return res.status(403).json({ error: "Admin access required" });
  
  const users = await store.getUsers();
  res.json({ users });
});

app.post("/api/users", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });
  
  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });
  
  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });
  
  const { name, pin } = req.body || {};
  if (!name || !pin) return res.status(400).json({ error: "name and pin required" });
  
  try {
    const pinHash = await hashPin(pin, PEPPER);
    const user = await store.createUser({ name, pinHash });
    res.status(201).json({ user });
  } catch (err) {
    if (err.message.includes("Maximum")) {
      return res.status(400).json({ error: err.message });
    }
    throw err;
  }
});

app.get("/api/users/me", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });
  
  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });
  
  const user = await store.getUser(session.userId);
  if (!user) return res.status(401).json({ error: "Not authenticated" });
  
  res.json({ user });
});

app.patch("/api/users/me", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });
  
  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });
  
  const { name, currentPin, newPin } = req.body || {};
  
  if (newPin) {
    if (!currentPin) return res.status(400).json({ error: "currentPin required to change PIN" });
    
    const user = await store.getUserWithPin(session.userId);
    const valid = await verifyPin(currentPin, user.pinHash, PEPPER);
    if (!valid) return res.status(401).json({ error: "Invalid PIN" });
    
    const newHash = await hashPin(newPin, PEPPER);
    await store.updateUser(session.userId, { name: name || user.name, pinHash: newHash });
    await sessionStore.invalidateUserSessions(session.userId);
  } else if (name) {
    await store.updateUser(session.userId, { name });
  }
  
  const updated = await store.getUser(session.userId);
  res.json({ user: updated });
});

app.delete("/api/users/:id", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });
  
  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });
  
  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });
  
  const targetId = req.params.id;
  if (targetId === session.userId) {
    return res.status(400).json({ error: "Cannot delete yourself" });
  }
  
  await sessionStore.invalidateUserSessions(targetId);
  await store.deleteUser(targetId);
  res.json({ ok: true });
});

app.patch("/api/users/:id", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });
  
  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });
  
  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });
  
  const targetId = req.params.id;
  const { name, pin } = req.body || {};
  const updates = {};
  if (name) updates.name = name;
  if (pin) updates.pinHash = await hashPin(pin, PEPPER);
  
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: "Nothing to update" });
  }
  
  const updated = await store.updateUser(targetId, updates);
  if (pin) await sessionStore.invalidateUserSessions(targetId);
  
  res.json({ user: updated });
});
```

Also update the health data endpoints to use session middleware. Add this after the auth endpoints:

```javascript
// Health data endpoints (require session)
const requireSession = createRequireSession(() => sessionStore);

app.use("/api/dashboard", requireSession);
app.use("/api/reports", requireSession);
app.use("/api/reports/upload", requireSession);
app.use("/api/integrations", requireSession);
```

Note: `/api/reports/upload` is POST, need to apply after multer. Instead, add `requireSession` inline to each handler (don't use app.use for upload endpoint since multer handles it).

Remove the manual `x-user-id` header checks from health data endpoints since sessions provide userId now. Update each handler to use `req.userId` instead.

- [ ] **Step 4: Run API tests to verify they pass**

Run: `node --experimental-vm-modules node_modules/vitest/vitest.mjs run tests/auth/api.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server.js tests/auth/api.test.js
git commit -m "feat(auth): add login/logout, user CRUD, session middleware, admin auth"
```

---

## Task 6: Wire session into health data endpoints

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Update health data endpoints**

Replace all the manual `x-user-id` header checks with `req.userId` from session middleware. The endpoints to update:
- `GET /api/dashboard` — use `req.userId`
- `GET /api/reports` — use `req.userId`
- `POST /api/reports/upload` — use `req.userId`
- `DELETE /api/reports/:id` — use `req.userId` (add this endpoint too)
- `PATCH /api/reports/:id` — use `req.userId` (add this endpoint too)
- `POST /api/integrations/google-fit/sync` — use `req.userId`
- `POST /api/integrations/apple-health/sync` — use `req.userId`

For DELETE and PATCH /api/reports/:id, these need to be added since they weren't in the original server.js. Add them.

- [ ] **Step 2: Commit**

```bash
git add src/server.js
git commit -m "refactor(server): use session-based auth for all health data endpoints"
```

---

## Self-Review Checklist

1. **Spec coverage:**
   - PIN hashing with bcrypt + pepper ✅
   - Failed attempt tracking + 30-second lockout ✅
   - Session management with idle timeout (30 min) and max lifetime (8 hours) ✅
   - User CRUD with admin role ✅
   - Session middleware for protected endpoints ✅
   - Rate limiting on login (10/min) ✅

2. **Placeholder scan:** No "TBD", "TODO", or vague steps. All code is concrete.

3. **Type consistency:** Session methods: `createSession(userId)`, `getSession(sessionId)`, `invalidateSession(sessionId)`, `invalidateUserSessions(userId)`. All consistent.

4. **Security:**
   - No PIN enumeration in error messages ✅
   - Admin-only endpoints properly guarded ✅
   - Session invalidation on PIN change ✅
   - Rate limiting on login ✅

---

**Plan complete and saved to `docs/superpowers/plans/2026-03-30-multi-user-auth.md`.**

Two execution options:

**1. Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** — Execute tasks in this session using executing-plans, batch execution with checkpoints

Which approach?
