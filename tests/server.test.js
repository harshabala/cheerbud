import { afterEach, describe, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";

import { createTempDir, login, setupOwner, startTestServer, waitFor } from "./helpers/testServer.js";

const cleanupDirs = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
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
      const sessionId = await login(server, { userId: user.id, pin: "4321" });
      const exported = await (await server.request("/api/export", { headers: { "x-session-id": sessionId } })).json();
      const idTables = exported.identity.tables;
      const recTables = exported.records.tables;

      expect(exported.version).toBe(3);
      expect(idTables.users.find((u) => u.id === user.id)).toBeDefined();
      expect(idTables.users.find((u) => u.id === user.id).pin_hash).toMatch(/^\$2/);
      expect(recTables.reports).toHaveLength(1);
      const subjectId = idTables.user_map.find((m) => m.user_id === user.id).subject_id;
      const googleFit = recTables.integration_state.find((i) => i.subject_id === subjectId && i.name === "googleFit");
      expect(JSON.parse(googleFit.doc).connected).toBe(true);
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

      const fileResponse = await server.request(payload.report.path, {
        headers: { "x-session-id": sessionId }
      });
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
      expect(exportedState.identity.tables.users.find((u) => u.id === sourceUser.id).pin_hash).toMatch(/^\$2/);

      const targetUser = await setupOwner(targetServer, { name: "Target Owner", pin: "2222" });
      const targetSessionId = await login(targetServer, { userId: targetUser.id, pin: "2222" });

      const importResponse = await targetServer.request("/api/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-session-id": targetSessionId
        },
        body: JSON.stringify({ bundle: exportedState })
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
        await fs.access(path.join(mobileDocsDir, "identity.json"));
        await fs.access(path.join(mobileDocsDir, "records.json"));
        return true;
      });
    } finally {
      await server.stop();
    }
  });
});
