# Production Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden CheerBud for production deployment as a paid product — security middleware, robust error handling, env validation, structured logging, and consistent API responses.

**Architecture:** New utility/middleware modules keep server.js focused on routing. Each task adds one focused file and wires it into server.js. Task 6 (response standardization) also updates the frontend.

**Tech Stack:** express-rate-limit, helmet, cors, Node.js built-ins

**Spec:** `docs/superpowers/specs/2026-03-22-production-hardening-design.md`

---

## File Map

| Action | File | Responsibility |
|--------|------|---------------|
| Create | `src/utils/logger.js` | Structured JSON logging |
| Create | `src/utils/catchAsync.js` | Async route error wrapper |
| Create | `src/utils/validateEnv.js` | Startup env checks |
| Create | `src/middleware/security.js` | Helmet, CORS, rate limiters |
| Modify | `src/server.js` | Wire everything, standardize responses |
| Modify | `public/app.js` | Parse new response envelope |
| Modify | `package.json` | Add dependencies |
| Modify | `.env.example` | Add ALLOWED_ORIGINS |

---

### Task 1: Structured Logging Utility

**Files:**
- Create: `src/utils/logger.js`

- [ ] **Step 1: Create logger.js**

```js
const levels = { INFO: "info", WARN: "warn", ERROR: "error" };

function formatLog(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(Object.keys(meta).length > 0 ? meta : {}),
  };
  return JSON.stringify(entry);
}

export const logger = {
  info(message, meta) {
    console.log(formatLog("INFO", message, meta));
  },
  warn(message, meta) {
    console.warn(formatLog("WARN", message, meta));
  },
  error(message, meta) {
    console.error(formatLog("ERROR", message, meta));
  },
};
```

- [ ] **Step 2: Verify module loads**

Run:
```bash
node -e "import('./src/utils/logger.js').then(m => m.logger.info('test', { foo: 'bar' }))"
```
Expected: JSON log line with timestamp, level, message, foo.

- [ ] **Step 3: Commit**

```bash
git add src/utils/logger.js
git commit -m "feat: add structured JSON logger utility"
```

---

### Task 2: catchAsync Utility

**Files:**
- Create: `src/utils/catchAsync.js`

- [ ] **Step 1: Create catchAsync.js**

```js
export function catchAsync(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
```

- [ ] **Step 2: Commit**

```bash
git add src/utils/catchAsync.js
git commit -m "feat: add catchAsync utility for async route error handling"
```

---

### Task 3: Environment Variable Validation

**Files:**
- Create: `src/utils/validateEnv.js`
- Modify: `.env.example`

- [ ] **Step 1: Create validateEnv.js**

```js
import { logger } from "./logger.js";

export function validateEnv() {
  const port = process.env.PORT;
  if (port !== undefined && (isNaN(Number(port)) || Number(port) <= 0)) {
    logger.error("PORT must be a positive number", { value: port });
    process.exit(1);
  }

  const integrations = [];

  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    integrations.push("Google Fit");
  } else {
    logger.warn("Google Fit integration disabled — GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET not set");
  }

  if (process.env.APPLE_HEALTH_INGEST_KEY) {
    integrations.push("Apple Health");
  } else {
    logger.warn("Apple Health ingest key not set — endpoint will accept unauthenticated requests");
  }

  if (integrations.length > 0) {
    logger.info("Available integrations", { integrations });
  }
}
```

- [ ] **Step 2: Add ALLOWED_ORIGINS to .env.example**

Append to `.env.example`:
```
ALLOWED_ORIGINS=http://localhost:3000
```

- [ ] **Step 3: Commit**

```bash
git add src/utils/validateEnv.js .env.example
git commit -m "feat: add startup environment variable validation"
```

---

### Task 4: Security Middleware

**Files:**
- Create: `src/middleware/security.js`
- Modify: `package.json` (install deps)

- [ ] **Step 1: Install dependencies**

```bash
npm install helmet cors express-rate-limit
```

- [ ] **Step 2: Create security.js**

```js
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";

export const helmetMiddleware = helmet();

export function corsMiddleware() {
  const allowedOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",").map((s) => s.trim())
    : [];

  return cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type", "x-api-key"],
  });
}

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "Too many requests, please try again later." },
});

export const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "Too many auth attempts, please try again later." },
});
```

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json src/middleware/security.js
git commit -m "feat: add security middleware — helmet, CORS, rate limiting"
```

---

### Task 5: Wire Everything into server.js + Standardize Responses

This is the main integration task. It modifies `src/server.js` to:
1. Import and apply all new middleware/utilities
2. Wrap all async handlers with `catchAsync`
3. Standardize all response shapes to `{ success, data/error }`
4. Replace all `console.*` with `logger.*`
5. Sanitize notes input
6. Call `validateEnv()` at startup

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Rewrite server.js**

Replace `src/server.js` with the fully updated version. Key changes:

**New imports (add after existing imports):**
```js
import { logger } from "./utils/logger.js";
import { catchAsync } from "./utils/catchAsync.js";
import { validateEnv } from "./utils/validateEnv.js";
import { helmetMiddleware, corsMiddleware, apiLimiter, authLimiter } from "./middleware/security.js";
```

**Apply middleware (after `const app = express();`):**
```js
app.use(helmetMiddleware);
app.use(corsMiddleware());
app.use("/api/", apiLimiter);
app.use("/api/integrations/google-fit/auth", authLimiter);
app.use("/api/integrations/google-fit/callback", authLimiter);
```

**Add request logging middleware (after other middleware):**
```js
app.use("/api/", (req, _res, next) => {
  logger.info("API request", { method: req.method, path: req.path });
  next();
});
```

**Sanitize notes in upload handler:**
```js
notes: (req.body.notes || "").replace(/<[^>]*>/g, ""),
```

**Wrap all async handlers with catchAsync.** Example:
```js
// Before:
app.get("/api/dashboard", async (_req, res) => { ... });
// After:
app.get("/api/dashboard", catchAsync(async (_req, res) => { ... }));
```

**Standardize all responses.** Example:
```js
// Before:
res.json({ status: "ok", timestamp: new Date().toISOString() });
// After:
res.json({ success: true, data: { status: "ok", timestamp: new Date().toISOString() } });
```

**Convert apple-health ingest from .then() to async/await:**
```js
app.post("/api/integrations/apple-health/ingest", catchAsync(async (req, res) => {
  const expectedKey = process.env.APPLE_HEALTH_INGEST_KEY;
  if (expectedKey && req.headers["x-api-key"] !== expectedKey) {
    res.status(401).json({ success: false, error: "Invalid API key" });
    return;
  }

  const result = validateAndNormalizeIngest(req.body);
  if (!result.valid) {
    res.status(400).json({ success: false, error: result.errors.join("; ") });
    return;
  }

  const integrationState = await updateIntegration("appleHealth", {
    connected: true,
    lastSync: new Date().toISOString(),
    data: result.data,
  });
  res.status(201).json({ success: true, data: { integration: integrationState } });
}));
```

**Update global error handler:**
```js
app.use((error, _req, res, _next) => {
  logger.error("Unhandled error", { message: error.message, stack: error.stack });

  if (error instanceof multer.MulterError) {
    res.status(400).json({ success: false, error: error.message });
    return;
  }

  const statusCode = error.statusCode || 500;
  const message = statusCode === 500 ? "Internal server error" : error.message || "Unexpected error";
  res.status(statusCode).json({ success: false, error: message });
});
```

**Replace console calls with logger:**
```js
// console.log(`Health app running...`) → logger.info("Health app running", { port: currentPort })
// console.warn(`Port busy...`) → logger.warn("Port busy, retrying", { port: currentPort })
// console.error(`Failed...`) → logger.error("Failed to start server", { message: error.message })
```

**Call validateEnv() before startServer:**
```js
validateEnv();
startServer(preferredPort);
```

**Complete list of response changes:**

| Endpoint | Old | New |
|----------|-----|-----|
| GET /api/health | `{ status, timestamp }` | `{ success: true, data: { status, timestamp } }` |
| GET /api/dashboard | `{ summary, trend, integrations, reports }` | `{ success: true, data: { summary, trend, integrations, reports } }` |
| GET /api/reports | `{ reports }` | `{ success: true, data: { reports } }` |
| POST /api/reports/upload | `{ report }` (201) | `{ success: true, data: { report } }` (201) |
| POST .../sync | `{ integration }` | `{ success: true, data: { integration } }` |
| POST .../disconnect | `{ ok: true }` | `{ success: true, data: {} }` |
| POST .../ingest | `{ integration }` (201) | `{ success: true, data: { integration } }` (201) |
| All errors | `{ error: "..." }` | `{ success: false, error: "..." }` |

- [ ] **Step 2: Run existing tests**

```bash
npx vitest run
```
Expected: 19 tests PASS (none of these test routes, so no impact).

- [ ] **Step 3: Verify app starts and health check works**

```bash
node src/server.js &
sleep 2
curl -s http://localhost:3000/api/health | head
kill %1
```
Expected: `{"success":true,"data":{"status":"ok","timestamp":"..."}}`

- [ ] **Step 4: Commit**

```bash
git add src/server.js
git commit -m "feat: wire security, logging, error handling, env validation, standardize API responses"
```

---

### Task 6: Update Frontend for New Response Envelope

**Files:**
- Modify: `public/app.js`

- [ ] **Step 1: Update requestJson to unwrap envelope**

Change the `requestJson` function to unwrap the new `{ success, data }` envelope:

```js
async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const payload = await response.json();

  if (!response.ok || payload.success === false) {
    throw new Error(payload.error || "Request failed");
  }

  return payload.data;
}
```

This is the key change — all callers already use `requestJson` and access properties like `data.summary`, `data.trend`, etc. By returning `payload.data` instead of `payload`, all downstream code works unchanged.

- [ ] **Step 2: Update upload form handler**

The upload form handler uses `fetch` directly instead of `requestJson`. Update it:

```js
document.getElementById("uploadForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const formData = new FormData(event.currentTarget);

  try {
    const response = await fetch("/api/reports/upload", {
      method: "POST",
      body: formData,
    });
    const payload = await response.json();
    if (!response.ok || payload.success === false) {
      throw new Error(payload.error || "Upload failed");
    }

    event.currentTarget.reset();
    await loadDashboard();
    showToast("Report uploaded successfully");
  } catch (error) {
    showToast(error.message, "error");
  }
});
```

- [ ] **Step 3: Verify dashboard loads in browser**

```bash
node src/server.js &
sleep 2
curl -s http://localhost:3000/ | head -5
kill %1
```
Expected: HTML loads. Manual browser check recommended.

- [ ] **Step 4: Commit**

```bash
git add public/app.js
git commit -m "feat: update frontend to parse standardized API response envelope"
```

---

### Task 7: Full Verification

- [ ] **Step 1: Run test suite**

```bash
npx vitest run
```
Expected: 19 tests PASS.

- [ ] **Step 2: Verify app starts with env validation logs**

```bash
node src/server.js 2>&1 | head -5 &
sleep 2
kill %1
```
Expected: JSON log lines showing env warnings and server start.

- [ ] **Step 3: Test rate limiting**

```bash
for i in $(seq 1 5); do curl -s http://localhost:3000/api/health | head -c 30; echo; done
```
Expected: All return `{"success":true,...}`.

- [ ] **Step 4: Test error response format**

```bash
curl -s -X POST http://localhost:3000/api/reports/upload | head
```
Expected: `{"success":false,"error":"..."}`.
