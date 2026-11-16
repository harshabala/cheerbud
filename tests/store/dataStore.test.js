import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { promises as fs } from "node:fs";
import { expect, test, afterAll, beforeEach, describe } from "vitest";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const tmpDir = join(__dirname, "../../test-tmp/dataStore");

beforeEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.mkdir(tmpDir, { recursive: true });
});

afterAll(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe("dataStore v2", () => {
  test("initialize creates v2 state with no users", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const state = await store.getState();
    expect(state.version).toBe(2);
    expect(state.metadata).toBeDefined();
    expect(state.metadata.createdAt).toBeDefined();
    expect(state.users).toEqual({});
    expect(state.userData).toEqual({});
  });

  test("createUser adds user with isAdmin false (non-first user)", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    await store.createUser({ name: "Admin", pinHash: "hash0" });
    const user = await store.createUser({ name: "Alice", pinHash: "hash123" });
    expect(user.id).toBeDefined();
    expect(user.name).toBe("Alice");
    expect(user.isAdmin).toBe(false);
    expect(user.pinHash).toBeUndefined();
  });

  test("first user created becomes admin", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Admin", pinHash: "hash123" });
    expect(user.isAdmin).toBe(true);
  });

  test("getUser returns user without pinHash", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const created = await store.createUser({ name: "Bob", pinHash: "secret" });
    const user = await store.getUser(created.id);
    expect(user.id).toBe(created.id);
    expect(user.name).toBe("Bob");
    expect(user.pinHash).toBeUndefined();
  });

  test("getUsers returns list without pinHash", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    await store.createUser({ name: "User1", pinHash: "hash1" });
    await store.createUser({ name: "User2", pinHash: "hash2" });
    const users = await store.getUsers();
    expect(users).toHaveLength(2);
    users.forEach((u) => expect(u.pinHash).toBeUndefined());
  });

  test("addReport adds to userData", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Test", pinHash: "hash" });
    const report = { id: "r1", type: "mood", date: "2026-01-01", score: 8 };
    await store.addReport(user.id, report);
    const userData = await store.getUserData(user.id);
    expect(userData.reports).toHaveLength(1);
    expect(userData.reports[0].id).toBe("r1");
  });

  test("updateIntegration updates user-scoped integration", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Test", pinHash: "hash" });
    await store.updateIntegration(user.id, "googleFit", {
      connected: true,
      lastSync: "2026-01-01T00:00:00Z",
    });
    const userData = await store.getUserData(user.id);
    expect(userData.integrations.googleFit.connected).toBe(true);
    expect(userData.integrations.googleFit.lastSync).toBe("2026-01-01T00:00:00Z");
  });

  test("deleteUser removes user and userData", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "DeleteMe", pinHash: "hash" });
    const uploadsDir = join(tmpDir, "uploads", user.id);
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(join(uploadsDir, "test.txt"), "hello");

    await store.deleteUser(user.id);

    const state = await store.getState();
    expect(state.users[user.id]).toBeUndefined();
    expect(state.userData[user.id]).toBeUndefined();
    await expect(fs.access(uploadsDir)).rejects.toThrow();
  });

  test("max 6 users enforced", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    for (let i = 0; i < 6; i++) {
      await store.createUser({ name: `User${i}`, pinHash: "hash" });
    }
    await expect(
      store.createUser({ name: "TooMany", pinHash: "hash" })
    ).rejects.toThrow("Maximum of 6 users");
  });

  test("a stray or corrupt app-state.json next to the databases is ignored and state is kept", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Test", pinHash: "hash" });

    const stateFile = join(tmpDir, "app-state.json");
    await fs.writeFile(stateFile, "corrupted json {{{");

    const recovered = await store.getState();
    expect(recovered.users[user.id].name).toBe("Test");
    expect(await fs.readFile(stateFile, "utf8")).toBe("corrupted json {{{");
  });

  test("recordFailedLogin locks after 5 attempts", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "LockTest", pinHash: "hash" });
    for (let i = 0; i < 5; i++) {
      await store.recordFailedLogin(user.id);
    }
    const updated = await store.getUser(user.id);
    expect(updated.failedAttempts).toBe(5);
    expect(updated.lockedUntil).toBeDefined();
  });

  test("repeated failures lengthen the lockout, up to a cap", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Escalate", pinHash: "hash" });
    const lockSeconds = async () => {
      const { lockedUntil } = await store.getUser(user.id);
      return Math.round((new Date(lockedUntil).getTime() - Date.now()) / 1000);
    };

    for (let i = 0; i < 5; i++) await store.recordFailedLogin(user.id);
    expect(await lockSeconds()).toBe(30);

    await store.recordFailedLogin(user.id);
    expect(await lockSeconds()).toBe(60);

    for (let i = 0; i < 10; i++) await store.recordFailedLogin(user.id);
    expect(await lockSeconds()).toBe(15 * 60);
  });

  test("concurrent writes do not lose updates", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Busy", pinHash: "hash" });

    await Promise.all(
      Array.from({ length: 10 }, (_, i) => store.addReport(user.id, { id: `r${i}`, originalName: `r${i}.pdf` }))
    );

    const data = await store.getUserData(user.id);
    expect(data.reports).toHaveLength(10);
  });

  test("deleteReport removes the stored file and rejects unknown reports", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Files", pinHash: "hash" });
    const filePath = join(tmpDir, "uploads", user.id, "f.pdf");
    await fs.mkdir(dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, "pdf");
    await store.addReport(user.id, { id: "r1", storedName: "f.pdf" });

    await store.deleteReport(user.id, "r1");
    await expect(fs.access(filePath)).rejects.toThrow();
    await expect(store.deleteReport(user.id, "r1")).rejects.toMatchObject({ status: 404 });
  });

  test("clearFailedLogin resets lock", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "ClearTest", pinHash: "hash" });
    for (let i = 0; i < 5; i++) {
      await store.recordFailedLogin(user.id);
    }
    await store.clearFailedLogin(user.id);
    const updated = await store.getUser(user.id);
    expect(updated.failedAttempts).toBe(0);
    expect(updated.lockedUntil).toBeNull();
  });

  test("deleteReport removes report by id", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Test", pinHash: "hash" });
    await store.addReport(user.id, { id: "r1", type: "mood", date: "2026-01-01", score: 8 });
    await store.addReport(user.id, { id: "r2", type: "mood", date: "2026-01-02", score: 7 });
    await store.deleteReport(user.id, "r1");
    const userData = await store.getUserData(user.id);
    expect(userData.reports).toHaveLength(1);
    expect(userData.reports[0].id).toBe("r2");
  });

  test("updateReport patches report", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "Test", pinHash: "hash" });
    await store.addReport(user.id, { id: "r1", type: "mood", date: "2026-01-01", score: 8 });
    await store.updateReport(user.id, "r1", { score: 9 });
    const userData = await store.getUserData(user.id);
    expect(userData.reports[0].score).toBe(9);
    expect(userData.reports[0].type).toBe("mood");
  });

  test("updateUser changes name and pinHash", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const user = await store.createUser({ name: "OldName", pinHash: "oldHash" });
    await store.updateUser(user.id, { name: "NewName", pinHash: "newHash" });
    const updated = await store.getUser(user.id);
    expect(updated.name).toBe("NewName");
    const withPin = await store.getUserWithPin(user.id);
    expect(withPin.pinHash).toBe("newHash");
  });

  test("migrateFromV1 creates admin user with v1 data", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const v1State = {
      reports: [{ id: "r1", type: "mood", score: 8 }],
      integrations: {
        googleFit: { connected: true, lastSync: "2026-01-01" },
      },
    };
    const migrated = await store.migrateFromV1(v1State, "DefaultUser", "pin123");
    expect(migrated.isAdmin).toBe(true);
    const state = await store.getState();
    expect(state.users[migrated.id]).toBeDefined();
    const userData = await store.getUserData(migrated.id);
    expect(userData.reports).toHaveLength(1);
    expect(userData.integrations.googleFit.connected).toBe(true);
  });

  test("migrateFromV1 is idempotent", async () => {
    const { createDataStore } = await import("../../src/store/dataStore.js");
    const store = createDataStore({ storageDir: tmpDir });
    const v1State = { reports: [{ id: "r1" }], integrations: {} };
    const first = await store.migrateFromV1(v1State, "User", "pin");
    const second = await store.migrateFromV1(v1State, "User", "pin");
    expect(first.id).toBe(second.id);
    const state = await store.getState();
    expect(Object.keys(state.users)).toHaveLength(1);
  });
});
