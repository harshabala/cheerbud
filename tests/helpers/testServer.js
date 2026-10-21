import { expect } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const serverModuleUrl = pathToFileURL(path.resolve("src/server.js")).href;

export async function createTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

export async function startTestServer({ storageDir, homeDir, extraEnv = {}, startOptions = {} } = {}) {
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
  const started = await mod.startServer({ port: 0, maxFallbacks: 0, host: "127.0.0.1", ...startOptions });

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
    address: started.server.address(),
    storageDir,
    async request(pathname, options = {}) {
      return fetch(`http://127.0.0.1:${started.port}${pathname}`, options);
    },
    stop
  };
}

export async function setupOwner(server, { name = "Owner", pin = "1234" } = {}) {
  const response = await server.request("/api/setup/owner", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, pin })
  });

  const payload = await response.json();
  expect(response.status).toBe(201);

  return payload.user;
}

export async function login(server, { userId, pin = "1234" }) {
  const response = await server.request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, pin })
  });

  const payload = await response.json();
  expect(response.status).toBe(200);

  return payload.sessionId;
}

export async function waitFor(check, { timeoutMs = 800, intervalMs = 20 } = {}) {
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
