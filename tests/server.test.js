import { afterEach, describe, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const serverModuleUrl = pathToFileURL(path.resolve("src/server.js")).href;

async function createTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function startTestServer({ storageDir, homeDir, extraEnv = {} } = {}) {
  const previousEnv = {
    CHEERBUD_STORAGE_DIR: process.env.CHEERBUD_STORAGE_DIR,
    CHEERBUD_UPLOADS_DIR: process.env.CHEERBUD_UPLOADS_DIR,
    CHEERBUD_PEPPER: process.env.CHEERBUD_PEPPER,
    HOME: process.env.HOME,
    CHEERBUD_SYNC_INTERVAL_MS: process.env.CHEERBUD_SYNC_INTERVAL_MS
  };

  process.env.CHEERBUD_STORAGE_DIR = storageDir;
  process.env.CHEERBUD_UPLOADS_DIR = path.join(storageDir, "uploads");
  process.env.CHEERBUD_PEPPER = "test-pepper-32-characters-minimum";
  process.env.HOME = homeDir || storageDir;

  for (const [key, value] of Object.entries(extraEnv)) {
    process.env[key] = value;
  }

  const mod = await import(`${serverModuleUrl}?t=${Date.now()}-${Math.random()}`);
  const started = await mod.startServer({ port: 0, maxFallbacks: 0, host: "127.0.0.1" });

  async function stop() {
    await new Promise((resolve, reject) => {
      started.server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });

    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }

  return {
    port: started.port,
    storageDir,
    async request(pathname, options = {}) {
      return fetch(`http://127.0.0.1:${started.port}${pathname}`, options);
    },
    stop
  };
}

async function setupOwner(server, { name = "Owner", pin = "1234" } = {}) {
  const response = await server.request("/api/setup/owner", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, pin })
  });

  const payload = await response.json();
  expect(response.status).toBe(201);

  return payload.user;
}

async function login(server, { userId, pin = "1234" }) {
  const response = await server.request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, pin })
  });

  const payload = await response.json();
  expect(response.status).toBe(200);

  return payload.sessionId;
}

async function waitFor(check, { timeoutMs = 800, intervalMs = 20 } = {}) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch {
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error("Condition not met before timeout");
}

const cleanupDirs = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
});

describe("server setup and data flows", () => {
  test("creates the first owner without an existing session", async () => {
    const storageDir = await createTempDir("cheerbud-server-");
    cleanupDirs.push(storageDir);
    const server = await startTestServer({ storageDir });

    try {
      const statusResponse = await server.request("/api/setup/status");
      expect(statusResponse.status).toBe(200);
      await expect(statusResponse.json()).resolves.toMatchObject({
        hasUsers: false,
        hasLegacyData: false
      });

      const user = await setupOwner(server, { name: "Harsha", pin: "1234" });
      expect(user.isAdmin).toBe(true);

      const listResponse = await server.request("/api/auth/users");
      expect(listResponse.status).toBe(200);
      await expect(listResponse.json()).resolves.toEqual({
        users: [
          expect.objectContaining({
            id: user.id,
            name: "Harsha",
            isAdmin: true
          })
        ]
      });
    } finally {
      await server.stop();
    }
  });

  test("imports legacy v1 data when the first owner is created", async () => {
    const storageDir = await createTempDir("cheerbud-legacy-");
    cleanupDirs.push(storageDir);

    await fs.writeFile(
      path.join(storageDir, "app-state.json"),
      JSON.stringify({
        reports: [{ id: "legacy-report", originalName: "lab.pdf" }],
        integrations: {
          googleFit: {
            connected: true,
            lastSync: "2026-03-30T00:00:00.000Z",
            data: { totals: { steps7d: 42000 } }
          }
        }
      }),
      "utf8"
    );

    const server = await startTestServer({ storageDir });

    try {
      const statusResponse = await server.request("/api/setup/status");
      expect(statusResponse.status).toBe(200);
      await expect(statusResponse.json()).resolves.toMatchObject({
        hasUsers: false,
        hasLegacyData: true
      });

      const user = await setupOwner(server, { name: "Migrated Owner", pin: "4321" });
      const state = JSON.parse(await fs.readFile(path.join(storageDir, "app-state.json"), "utf8"));

      expect(state.version).toBe(2);
      expect(state.users[user.id]).toBeDefined();
      expect(state.users[user.id].pinHash).toMatch(/^\$2/);
      expect(state.userData[user.id].reports).toHaveLength(1);
      expect(state.userData[user.id].integrations.googleFit.connected).toBe(true);
    } finally {
      await server.stop();
    }
  });

  test("uploading a report stores and serves it from a user-scoped path", async () => {
    const storageDir = await createTempDir("cheerbud-upload-");
    cleanupDirs.push(storageDir);
    const server = await startTestServer({ storageDir });

    try {
      const user = await setupOwner(server, { pin: "2468" });
      const sessionId = await login(server, { userId: user.id, pin: "2468" });

      const form = new FormData();
      form.set("notes", "steps 8000 calories 2100");
      form.set(
        "report",
        new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], "report.pdf", {
          type: "application/pdf"
        })
      );

      const uploadResponse = await server.request("/api/reports/upload", {
        method: "POST",
        headers: { "x-session-id": sessionId },
        body: form
      });

      expect(uploadResponse.status).toBe(201);
      const payload = await uploadResponse.json();

      expect(payload.report.path).toBe(`/uploads/${user.id}/${payload.report.storedName}`);
      await expect(
        fs.access(path.join(storageDir, "uploads", user.id, payload.report.storedName))
      ).resolves.toBeUndefined();

      const fileResponse = await server.request(payload.report.path);
      expect(fileResponse.status).toBe(200);
    } finally {
      await server.stop();
    }
  });

  test("exported state can be imported into another instance and preserve login credentials", async () => {
    const sourceStorageDir = await createTempDir("cheerbud-export-");
    const targetStorageDir = await createTempDir("cheerbud-import-");
    cleanupDirs.push(sourceStorageDir, targetStorageDir);

    const sourceServer = await startTestServer({ storageDir: sourceStorageDir });
    const targetServer = await startTestServer({ storageDir: targetStorageDir });

    try {
      const sourceUser = await setupOwner(sourceServer, { name: "Source Owner", pin: "1111" });
      const sourceSessionId = await login(sourceServer, { userId: sourceUser.id, pin: "1111" });

      const exportResponse = await sourceServer.request("/api/export", {
        headers: { "x-session-id": sourceSessionId }
      });
      expect(exportResponse.status).toBe(200);
      const exportedState = await exportResponse.json();
      expect(exportedState.users[sourceUser.id].pinHash).toMatch(/^\$2/);

      const targetUser = await setupOwner(targetServer, { name: "Target Owner", pin: "2222" });
      const targetSessionId = await login(targetServer, { userId: targetUser.id, pin: "2222" });

      const importResponse = await targetServer.request("/api/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-session-id": targetSessionId
        },
        body: JSON.stringify({ state: exportedState })
      });
      expect(importResponse.status).toBe(200);

      const loginResponse = await targetServer.request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: sourceUser.id, pin: "1111" })
      });

      expect(loginResponse.status).toBe(200);
    } finally {
      await sourceServer.stop();
      await targetServer.stop();
    }
  });

  test("enabled sync starts on server boot and writes the remote state", async () => {
    const storageDir = await createTempDir("cheerbud-sync-storage-");
    const homeDir = await createTempDir("cheerbud-sync-home-");
    cleanupDirs.push(storageDir, homeDir);

    const mobileDocsDir = path.join(
      homeDir,
      "Library",
      "Mobile Documents",
      "com~apple~CloudDocs",
      "Documents",
      "CheerBud"
    );
    await fs.mkdir(mobileDocsDir, { recursive: true });
    await fs.writeFile(
      path.join(storageDir, "sync-config.json"),
      JSON.stringify({ enabled: true, provider: "icloud" }),
      "utf8"
    );

    const server = await startTestServer({
      storageDir,
      homeDir,
      extraEnv: { CHEERBUD_SYNC_INTERVAL_MS: "25" }
    });

    try {
      await waitFor(async () => {
        const remoteState = path.join(mobileDocsDir, "app-state.json");
        await fs.access(remoteState);
        return true;
      });
    } finally {
      await server.stop();
    }
  });
});
