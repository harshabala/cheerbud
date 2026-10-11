# CheerBud Rate Limiting, Audit Logging & Export/Import Plan

**Goal:** Complete Milestone 5 from the architecture spec — rate limiting on all endpoints, audit logging to `storage/logs/app.log`, and admin-only export/import.

---

## Task 1: Rate Limiting Middleware

**Files:** `src/server.js`, `src/auth/rateLimit.js` (new)

**Spec requirements (Section 9):**
- `/api/auth/login`: 10 attempts/min per IP (already done)
- `/api/users` POST: 5 attempts/min
- `/api/users/:id` PATCH/DELETE: 10 attempts/min
- All other endpoints: 100 attempts/min

**Implementation:**

Create `src/auth/rateLimit.js`:

```javascript
// Sliding window rate limiter
export function createRateLimiter({ windowMs, maxHits, keyFn }) {
  const hits = new Map();

  function cleanup() {
    const now = Date.now();
    for (const [key, times] of hits) {
      const recent = times.filter(t => now - t < windowMs);
      if (recent.length === 0) hits.delete(key);
      else hits.set(key, recent);
    }
  }

  return function rateLimit(req) {
    cleanup();
    const key = keyFn(req);
    const now = Date.now();
    const times = hits.get(key) || [];
    const recent = times.filter(t => now - t < windowMs);
    if (recent.length >= maxHits) return false;
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}
```

Add to server.js imports:
```javascript
import { createRateLimiter } from "./auth/rateLimit.js";
```

Add rate limiters after sessionStore:
```javascript
const rateLimiters = {
  login: createRateLimiter({ windowMs: 60_000, maxHits: 10, keyFn: req => req.ip }),
  createUser: createRateLimiter({ windowMs: 60_000, maxHits: 5, keyFn: req => req.ip }),
  patchUser: createRateLimiter({ windowMs: 60_000, maxHits: 10, keyFn: req => req.ip }),
  default: createRateLimiter({ windowMs: 60_000, maxHits: 100, keyFn: req => req.headers["x-session-id"] || req.ip }),
};
```

Apply rate limiting to endpoints. Wrap `app.post("/api/auth/login", ...)` — already done but needs updating.

For each endpoint, apply the appropriate limiter as middleware. The cleanest pattern is to apply a `requireRateLimit` middleware per endpoint:

```javascript
function requireRateLimit(limiter) {
  return (req, res, next) => {
    if (!limiter(req)) {
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    next();
  };
}
```

**Endpoint coverage:**
- `POST /api/auth/login` → `rateLimiters.login`
- `POST /api/users` → `rateLimiters.createUser`
- `PATCH /api/users/:id` → `rateLimiters.patchUser`
- `DELETE /api/users/:id` → `rateLimiters.patchUser`
- All other endpoints → `rateLimiters.default`

---

## Task 2: Audit Logging

**Files:** `src/server.js`, `src/auth/auditLog.js` (new)

**Spec requirements (Section 10):**
Logged to `storage/logs/app.log` (JSON lines):
- Failed login attempts (userId if known, IP, timestamp)
- Successful login (userId, timestamp)
- PIN changes (userId, timestamp, no PIN value)
- User creation/deletion (admin userId, target userId, timestamp)
- Export/import operations (admin userId, timestamp)
- Startup recovery events

**Implementation:**

Create `src/auth/auditLog.js`:

```javascript
import { promises as fs } from "node:fs";
import path from "node:path";

const LOG_DIR = process.env.CHEERBUD_STORAGE_DIR
  ? path.resolve(process.env.CHEERBUD_STORAGE_DIR)
  : path.join(process.env.HOME || "", "Library", "Application Support", "CheerBud Health", "storage");

const LOG_FILE = path.join(LOG_DIR, "logs", "app.log");

async function ensureLogDir() {
  await fs.mkdir(path.join(LOG_DIR, "logs"), { recursive: true });
}

export async function auditLog(event) {
  try {
    await ensureLogDir();
    const line = JSON.stringify({ ...event, timestamp: new Date().toISOString() }) + "\n";
    await fs.appendFile(LOG_FILE, line, "utf8");
  } catch (err) {
    console.warn("[audit] Failed to write log:", err?.message);
  }
}
```

Add logging calls in server.js:

**Successful login** (in `/api/auth/login` after `sessionStore.createSession`):
```javascript
await auditLog({ type: "LOGIN_SUCCESS", userId: user.id });
```

**Failed login** (in `/api/auth/login` after failed verify):
```javascript
await auditLog({ type: "LOGIN_FAILED", userId: req.body?.userId || null, ip: req.ip });
```

**PIN change** (in `/api/users/me` PATCH when `newPin` is set):
```javascript
await auditLog({ type: "PIN_CHANGE", userId: session.userId });
```

**User created** (in `POST /api/users` after `store.createUser`):
```javascript
await auditLog({ type: "USER_CREATED", adminUserId: session.userId, targetUserId: user.id });
```

**User deleted** (in `DELETE /api/users/:id` after `store.deleteUser`):
```javascript
await auditLog({ type: "USER_DELETED", adminUserId: session.userId, targetUserId: targetId });
```

**Startup recovery** (in `init()` when recovery is triggered):
```javascript
await auditLog({ type: "STARTUP_RECOVERY", action: "migrated" });
await auditLog({ type: "STARTUP_RECOVERY", action: "restored_from_backup" });
```

---

## Task 3: Export/Import Endpoints

**Files:** `src/server.js`

**Spec requirements (Section 8):**
- `GET /api/export` — Admin only, export all data as JSON
- `POST /api/import` — Admin only, import data from JSON

**Implementation:**

Add endpoints before the error handler:

```javascript
app.get("/api/export", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const state = await store.getState();
  
  // Redact PIN hashes from export
  const exportState = {
    ...state,
    users: Object.fromEntries(
      Object.entries(state.users).map(([id, u]) => [id, { ...u, pinHash: undefined }])
    )
  };

  await auditLog({ type: "EXPORT", adminUserId: session.userId });

  res.json(exportState);
});

app.post("/api/import", async (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return res.status(401).json({ error: "Not authenticated" });

  const session = await sessionStore.getSession(sessionId);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const admin = await store.getUser(session.userId);
  if (!admin || !admin.isAdmin) return res.status(403).json({ error: "Admin access required" });

  const { state } = req.body || {};
  if (!state || typeof state !== "object") {
    return res.status(400).json({ error: "state object required" });
  }

  // Validate basic structure
  if (!state.users || !state.userData || !state.version) {
    return res.status(400).json({ error: "Invalid state format" });
  }

  await store.saveState(state);

  await auditLog({ type: "IMPORT", adminUserId: session.userId });

  res.json({ ok: true });
});
```

Also add the import to server.js:
```javascript
import { auditLog } from "./auth/auditLog.js";
```

---

## Commit

```bash
git add src/server.js src/auth/rateLimit.js src/auth/auditLog.js
git commit -m "feat(security): add rate limiting, audit logging, and export/import"
```
