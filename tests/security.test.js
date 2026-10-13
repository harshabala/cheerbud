import { afterEach, describe, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { createTempDir, startTestServer, setupOwner, login } from "./helpers/server.js";

const cleanupDirs = [];
afterEach(async () => {
  await Promise.all(cleanupDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function boot() {
  const storageDir = await createTempDir("cheerbud-sec-");
  cleanupDirs.push(storageDir);
  return startTestServer({ storageDir });
}

const json = (body, sessionId) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...(sessionId ? { "x-session-id": sessionId } : {}) },
  body: JSON.stringify(body)
});

describe("security headers and API gate", () => {
  test("responses carry CSP, nosniff, frame and no-store headers", async () => {
    const server = await boot();
    try {
      const page = await server.request("/");
      expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
      expect(page.headers.get("x-content-type-options")).toBe("nosniff");
      expect(page.headers.get("x-frame-options")).toBe("DENY");
      expect(page.headers.get("x-powered-by")).toBeNull();
      const api = await server.request("/api/setup/status");
      expect(api.headers.get("cache-control")).toBe("no-store");
    } finally {
      await server.stop();
    }
  });

  test("protected endpoints reject missing, forged and header-spoofed sessions", async () => {
    const server = await boot();
    try {
      for (const route of ["/api/dashboard", "/api/reports", "/api/users", "/api/export", "/api/insights/settings", "/api/sync/status"]) {
        const res = await server.request(route);
        expect(res.status, route).toBe(401);
        const forged = await server.request(route, { headers: { "x-session-id": "f".repeat(64), "x-user-id": "admin" } });
        expect(forged.status, route).toBe(401);
      }
    } finally {
      await server.stop();
    }
  });

  test("unknown API routes return JSON 404 and malformed JSON returns 400", async () => {
    const server = await boot();
    try {
      const user = await setupOwner(server, { pin: "1234" });
      const session = await login(server, { userId: user.id });
      const missing = await server.request("/api/does-not-exist", { headers: { "x-session-id": session } });
      expect(missing.status).toBe(404);
      const bad = await server.request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not json"
      });
      expect(bad.status).toBe(400);
      const huge = await server.request("/api/auth/login", json({ userId: "a", pin: "1", pad: "x".repeat(300_000) }));
      expect(huge.status).toBe(413);
    } finally {
      await server.stop();
    }
  });
});

describe("auth hardening", () => {
  test("repeated wrong PINs lock the account even for the right PIN, and attempts are not leaked", async () => {
    const server = await boot();
    try {
      const user = await setupOwner(server, { pin: "1234" });
      for (let i = 0; i < 5; i += 1) {
        const res = await server.request("/api/auth/login", json({ userId: user.id, pin: "9999" }));
        expect(res.status).toBe(401);
      }
      const locked = await server.request("/api/auth/login", json({ userId: user.id, pin: "1234" }));
      expect(locked.status).toBe(401);
      expect((await locked.json()).error).toMatch(/locked/i);
      expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(0);
    } finally {
      await server.stop();
    }
  });

  test("login validates input shape and rate limits per IP", async () => {
    const server = await boot();
    try {
      const user = await setupOwner(server, { pin: "1234" });
      const bad = await server.request("/api/auth/login", json({ userId: { $ne: 1 }, pin: "1234" }));
      expect(bad.status).toBe(400);
      const traversal = await server.request("/api/auth/login", json({ userId: "../x", pin: "1234" }));
      expect(traversal.status).toBe(400);

      let last;
      for (let i = 0; i < 12; i += 1) {
        last = await server.request("/api/auth/login", json({ userId: user.id, pin: "0000" }));
      }
      expect(last.status).toBe(429);
    } finally {
      await server.stop();
    }
  });

  test("setup and user creation validate name and PIN", async () => {
    const server = await boot();
    try {
      expect((await server.request("/api/setup/owner", json({ name: "x".repeat(80), pin: "1234" }))).status).toBe(400);
      expect((await server.request("/api/setup/owner", json({ name: "Ok", pin: "12" }))).status).toBe(400);
      expect((await server.request("/api/setup/owner", json({ name: ["a"], pin: "1234" }))).status).toBe(400);
      const user = await setupOwner(server, { name: "Ok", pin: "1234" });
      const session = await login(server, { userId: user.id });
      expect((await server.request("/api/users", json({ name: "Kid", pin: "abcd" }, session))).status).toBe(400);
      expect((await server.request("/api/users", json({ name: "Kid", pin: "4321" }, session))).status).toBe(201);
    } finally {
      await server.stop();
    }
  });

  test("changing PIN invalidates sessions and counts wrong current PINs", async () => {
    const server = await boot();
    try {
      const user = await setupOwner(server, { pin: "1234" });
      const session = await login(server, { userId: user.id });
      const wrong = await server.request("/api/users/me", { ...json({ currentPin: "0000", newPin: "5678" }, session), method: "PATCH" });
      expect(wrong.status).toBe(401);
      const ok = await server.request("/api/users/me", { ...json({ currentPin: "1234", newPin: "5678" }, session), method: "PATCH" });
      expect(ok.status).toBe(200);
      const after = await server.request("/api/dashboard", { headers: { "x-session-id": session } });
      expect(after.status).toBe(401);
    } finally {
      await server.stop();
    }
  });
});

describe("data and file protection", () => {
  test("uploads use the MIME-derived extension, reject other types, and are isolated per user", async () => {
    const server = await boot();
    try {
      const owner = await setupOwner(server, { pin: "1234" });
      const ownerSession = await login(server, { userId: owner.id });
      const second = await (await server.request("/api/users", json({ name: "Kid", pin: "4321" }, ownerSession))).json();
      const kidSession = await login(server, { userId: second.user.id, pin: "4321" });

      const html = new FormData();
      html.set("report", new File(["<script>alert(1)</script>"], "evil.html", { type: "text/html" }));
      const rejected = await server.request("/api/reports/upload", { method: "POST", headers: { "x-session-id": ownerSession }, body: html });
      expect(rejected.status).toBe(415);

      const sneaky = new FormData();
      sneaky.set("report", new File([new Uint8Array([137, 80, 78, 71])], "x.html", { type: "image/png" }));
      const accepted = await server.request("/api/reports/upload", {
        method: "POST",
        headers: { "x-session-id": ownerSession, "x-user-id": "../../etc" },
        body: sneaky
      });
      expect(accepted.status).toBe(201);
      const { report } = await accepted.json();
      expect(report.storedName).toMatch(/\.png$/);

      const otherUser = await server.request(report.path, { headers: { "x-session-id": kidSession } });
      expect(otherUser.status).toBe(404);

      const remove = await server.request(`/api/reports/${report.id}`, { method: "DELETE", headers: { "x-session-id": ownerSession } });
      expect(remove.status).toBe(200);
      await expect(fs.access(`${server.storageDir}/uploads/${owner.id}/${report.storedName}`)).rejects.toThrow();
      const again = await server.request(`/api/reports/${report.id}`, { method: "DELETE", headers: { "x-session-id": ownerSession } });
      expect(again.status).toBe(404);
    } finally {
      await server.stop();
    }
  });

  test("AI settings never return the stored API key and validate provider", async () => {
    const server = await boot();
    try {
      const owner = await setupOwner(server, { pin: "1234" });
      const session = await login(server, { userId: owner.id });
      const patch = (body) => server.request("/api/insights/settings", { ...json(body, session), method: "PATCH" });
      expect((await patch({ provider: "evil" })).status).toBe(400);
      const saved = await (await patch({ enabled: true, provider: "openai", apiKey: "sk-secret-value" })).json();
      expect(saved.settings.apiKey).toBeUndefined();
      expect(saved.settings.hasApiKey).toBe(true);
      const read = await (await server.request("/api/insights/settings", { headers: { "x-session-id": session } })).json();
      expect(JSON.stringify(read)).not.toContain("sk-secret-value");
    } finally {
      await server.stop();
    }
  });

  test("integration endpoints reject non-http bridge URLs and malformed tokens", async () => {
    const server = await boot();
    try {
      const owner = await setupOwner(server, { pin: "1234" });
      const session = await login(server, { userId: owner.id });
      const apple = await server.request("/api/integrations/apple-health/sync", json({ bridgeUrl: "file:///etc/passwd" }, session));
      expect(apple.status).toBe(400);
      const google = await server.request("/api/integrations/google-fit/sync", json({ accessToken: "has space" }, session));
      expect(google.status).toBe(400);
    } finally {
      await server.stop();
    }
  });

  test("import rejects structurally invalid state and non-admin callers; export is an attachment", async () => {
    const server = await boot();
    try {
      const owner = await setupOwner(server, { pin: "1234" });
      const session = await login(server, { userId: owner.id });
      const kid = await (await server.request("/api/users", json({ name: "Kid", pin: "4321" }, session))).json();
      const kidSession = await login(server, { userId: kid.user.id, pin: "4321" });

      const exported = await server.request("/api/export", { headers: { "x-session-id": session } });
      expect(exported.headers.get("content-disposition")).toContain("attachment");
      const state = await exported.json();

      expect((await server.request("/api/export", { headers: { "x-session-id": kidSession } })).status).toBe(403);
      expect((await server.request("/api/import", json({ state }, kidSession))).status).toBe(403);

      const tampered = structuredClone(state);
      tampered.userData[owner.id].reports.push({ id: "r", storedName: "../../etc/passwd" });
      expect((await server.request("/api/import", json({ state: tampered }, session))).status).toBe(400);

      const noAdmin = structuredClone(state);
      for (const u of Object.values(noAdmin.users)) u.isAdmin = false;
      expect((await server.request("/api/import", json({ state: noAdmin }, session))).status).toBe(400);

      const good = await server.request("/api/import", json({ state }, session));
      expect(good.status).toBe(200);
      // A successful import voids all sessions.
      expect((await server.request("/api/dashboard", { headers: { "x-session-id": session } })).status).toBe(401);
    } finally {
      await server.stop();
    }
  });

  test("state file is stored owner-only on disk", async () => {
    const server = await boot();
    try {
      await setupOwner(server, { pin: "1234" });
      const mode = (await fs.stat(`${server.storageDir}/app-state.json`)).mode & 0o777;
      expect(mode).toBe(0o600);
    } finally {
      await server.stop();
    }
  });
});

describe("operability", () => {
  test("health reports version, uptime and dependency checks", async () => {
    const server = await boot();
    try {
      const res = await server.request("/api/health");
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toMatchObject({ status: "ok", checks: { storage: "ok", state: "ok" } });
      expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
      expect(typeof body.uptimeSeconds).toBe("number");
    } finally {
      await server.stop();
    }
  });
});
