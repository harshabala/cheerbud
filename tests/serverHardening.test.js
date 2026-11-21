import { afterEach, describe, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";

import { createTempDir, login, setupOwner, startTestServer } from "./helpers/testServer.js";

const cleanupDirs = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
  );
});

async function withServer(fn, options = {}) {
  const storageDir = await createTempDir("cheerbud-hardening-");
  cleanupDirs.push(storageDir);
  const server = await startTestServer({ storageDir, ...options });
  try {
    await fn(server);
  } finally {
    await server.stop();
  }
}

function jsonRequest(server, pathname, { method = "POST", body, sessionId } = {}) {
  return server.request(pathname, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(sessionId ? { "x-session-id": sessionId } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function ownerSession(server, pin = "2468") {
  const user = await setupOwner(server, { pin });
  const sessionId = await login(server, { userId: user.id, pin });
  return { user, sessionId };
}

async function uploadReport(server, sessionId, { name = "report.pdf", type = "application/pdf", bytes } = {}) {
  const form = new FormData();
  form.set("notes", "steps 8000");
  form.set("report", new File([bytes || new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], name, { type }));
  const response = await server.request("/api/reports/upload", {
    method: "POST",
    headers: { "x-session-id": sessionId },
    body: form
  });
  expect(response.status).toBe(201);
  return (await response.json()).report;
}

async function expectAlive(server) {
  const response = await server.request("/api/health");
  expect(response.status).toBe(200);
}

describe("error handling", () => {
  test("an invalid PIN during owner setup returns 400 and the server keeps running", async () => {
    await withServer(async (server) => {
      const response = await jsonRequest(server, "/api/setup/owner", { body: { name: "Owner", pin: "abc" } });
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: "PIN must be 4-6 digits" });
      await expectAlive(server);
    });
  });

  test("updating or deleting an unknown user returns 404 instead of crashing", async () => {
    await withServer(async (server) => {
      const { sessionId } = await ownerSession(server);

      const patch = await jsonRequest(server, "/api/users/missing", { method: "PATCH", body: { name: "X" }, sessionId });
      expect(patch.status).toBe(404);

      const del = await jsonRequest(server, "/api/users/missing", { method: "DELETE", sessionId });
      expect(del.status).toBe(404);

      await expectAlive(server);
    });
  });

  test("unknown API routes return a JSON 404", async () => {
    await withServer(async (server) => {
      const response = await server.request("/api/does-not-exist");
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toEqual({ error: "Not found" });
    });
  });

  test("responses carry basic security headers", async () => {
    await withServer(async (server) => {
      const response = await server.request("/");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("x-frame-options")).toBe("DENY");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    });
  });
});

describe("report files", () => {
  test("uploaded files require the owner's session", async () => {
    await withServer(async (server) => {
      const { sessionId } = await ownerSession(server);
      const report = await uploadReport(server, sessionId);

      const anonymous = await server.request(report.path);
      expect(anonymous.status).toBe(401);

      const createMember = await jsonRequest(server, "/api/users", { body: { name: "Kid", pin: "1357" }, sessionId });
      const member = (await createMember.json()).user;
      const memberSession = await login(server, { userId: member.id, pin: "1357" });
      const otherUser = await server.request(report.path, { headers: { "x-session-id": memberSession } });
      expect(otherUser.status).toBe(404);

      const owner = await server.request(report.path, { headers: { "x-session-id": sessionId } });
      expect(owner.status).toBe(200);
      expect(owner.headers.get("content-type")).toBe("application/pdf");
      expect(owner.headers.get("x-content-type-options")).toBe("nosniff");
    });
  });

  test("stored file extension comes from the MIME type, not the client file name", async () => {
    await withServer(async (server) => {
      const { sessionId } = await ownerSession(server);
      const report = await uploadReport(server, sessionId, {
        name: "evil.html",
        type: "application/pdf",
        bytes: new TextEncoder().encode("<script>alert(1)</script>")
      });

      expect(report.storedName).toMatch(/\.pdf$/);
      const file = await server.request(report.path, { headers: { "x-session-id": sessionId } });
      expect(file.headers.get("content-type")).toBe("application/pdf");
    });
  });

  test("deleting a report removes its file, and missing reports return 404", async () => {
    await withServer(async (server) => {
      const { user, sessionId } = await ownerSession(server);
      const report = await uploadReport(server, sessionId);
      const filePath = path.join(server.storageDir, "uploads", user.id, report.storedName);

      const del = await jsonRequest(server, `/api/reports/${report.id}`, { method: "DELETE", sessionId });
      expect(del.status).toBe(200);
      await expect(fs.access(filePath)).rejects.toThrow();

      const again = await jsonRequest(server, `/api/reports/${report.id}`, { method: "DELETE", sessionId });
      expect(again.status).toBe(404);

      const patch = await jsonRequest(server, `/api/reports/${report.id}`, { method: "PATCH", body: { notes: "x" }, sessionId });
      expect(patch.status).toBe(404);
    });
  });
});

describe("AI settings", () => {
  test("stored API keys are never sent back to the client", async () => {
    await withServer(async (server) => {
      const { sessionId } = await ownerSession(server);

      const patch = await jsonRequest(server, "/api/insights/settings", {
        method: "PATCH",
        body: { enabled: true, provider: "gemini", apiKey: "secret-test-key" },
        sessionId
      });
      expect(patch.status).toBe(200);
      const patched = (await patch.json()).settings;
      expect(patched).not.toHaveProperty("apiKey");
      expect(patched).toMatchObject({ enabled: true, provider: "gemini", hasApiKey: true });

      const get = await server.request("/api/insights/settings", { headers: { "x-session-id": sessionId } });
      const settings = (await get.json()).settings;
      expect(JSON.stringify(settings)).not.toContain("secret-test-key");
      expect(settings.hasApiKey).toBe(true);
    });
  });

  test("an unknown AI provider is rejected", async () => {
    await withServer(async (server) => {
      const { sessionId } = await ownerSession(server);
      const response = await jsonRequest(server, "/api/insights/settings", {
        method: "PATCH",
        body: { provider: "nope" },
        sessionId
      });
      expect(response.status).toBe(400);
    });
  });
});

describe("network binding", () => {
  test("the server listens on loopback by default", async () => {
    await withServer(
      async (server) => {
        expect(server.address.address).toBe("127.0.0.1");
      },
      { startOptions: { host: undefined } }
    );
  });
});

describe("access control", () => {
  test("protected routes need a session and admin routes need an admin", async () => {
    await withServer(async (server) => {
      const { sessionId } = await ownerSession(server);
      const created = await jsonRequest(server, "/api/users", { body: { name: "Kid", pin: "1357" }, sessionId });
      const member = (await created.json()).user;
      const memberSession = await login(server, { userId: member.id, pin: "1357" });

      const sessionRoutes = [
        ["GET", "/api/users/me"],
        ["GET", "/api/insights/settings"],
        ["GET", "/api/insights/latest"],
        ["GET", "/api/sync/status"],
        ["GET", "/api/dashboard"],
        ["POST", "/api/integrations/google-fit/sync"],
        ["POST", "/api/integrations/apple-health/sync"]
      ];
      for (const [method, route] of sessionRoutes) {
        const anonymous = await jsonRequest(server, route, { method, body: method === "GET" ? undefined : {} });
        expect(anonymous.status, `${method} ${route}`).toBe(401);
        const asMember = await jsonRequest(server, route, { method, body: method === "GET" ? undefined : {}, sessionId: memberSession });
        expect(asMember.status, `${method} ${route} as member`).toBe(200);
      }

      const adminRoutes = [
        ["GET", "/api/users"],
        ["GET", "/api/export"],
        ["POST", "/api/import", { state: {} }],
        ["POST", "/api/users", { name: "X", pin: "1111" }],
        ["PATCH", `/api/users/${member.id}`, { name: "Y" }],
        ["DELETE", `/api/users/${member.id}`],
        ["PATCH", "/api/sync/settings", { enabled: false }]
      ];
      for (const [method, route, body] of adminRoutes) {
        const anonymous = await jsonRequest(server, route, { method, body });
        expect(anonymous.status, `${method} ${route}`).toBe(401);
        const asMember = await jsonRequest(server, route, { method, body, sessionId: memberSession });
        expect(asMember.status, `${method} ${route} as member`).toBe(403);
      }

      const asOwner = await jsonRequest(server, "/api/users", { method: "GET", sessionId });
      expect(asOwner.status).toBe(200);

      const restored = await server.request("/api/auth/session", { headers: { "x-session-id": memberSession } });
      expect(restored.status).toBe(200);
      await expect(restored.json()).resolves.toMatchObject({ userId: member.id, isAdmin: false });
    });
  });
});
