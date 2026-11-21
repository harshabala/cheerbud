import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createTempDir, startTestServer, setupOwner, login } from "./helpers/testServer.js";
import { createDataStore } from "../src/store/dataStore.js";

describe("family profiles", () => {
  let tempDir;
  let server;

  beforeEach(async () => {
    tempDir = await createTempDir("cheerbud-profiles-");
  });

  afterEach(async () => {
    if (server) {
      const s = server;
      server = null;
      await s.stop();
    }
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("creates and manages family profiles without separate PINs", async () => {
    const storageDir = path.join(tempDir, "storage");
    await fs.mkdir(storageDir, { recursive: true });
    const store = createDataStore({ storageDir });

    const owner = await store.createUser({ name: "Primary Owner", pinHash: "hash-1" });

    // Create 2 family profiles
    const dad = await store.createProfile(owner.id, { name: "Dad", relationship: "Parent" });
    const mom = await store.createProfile(owner.id, { name: "Mom", relationship: "Parent" });

    expect(dad.id).toBeDefined();
    expect(dad.name).toBe("Dad");
    expect(dad.relationship).toBe("Parent");

    const list = await store.listProfiles(owner.id);
    expect(list.length).toBe(2);
    expect(list.map((p) => p.name).sort()).toEqual(["Dad", "Mom"]);

    // Separate records and subjects:
    // Adding observation to Dad does not show in Mom or Owner
    store.measures.addObservations(dad.id, [
      {
        measureId: "hba1c",
        observedOn: "2026-03-01",
        value: 7.2,
        valueType: "numeric",
        unit: "%",
        range: { low: 4.0, high: 5.6, text: "4.0 - 5.6" },
        provenance: { sourceKind: "manual", readAt: new Date().toISOString() }
      }
    ]);

    const dadMeasures = store.measures.listMeasures(dad.id);
    const momMeasures = store.measures.listMeasures(mom.id);
    const ownerMeasures = store.measures.listMeasures(owner.id);

    expect(dadMeasures.length).toBe(1);
    expect(dadMeasures[0].measureId).toBe("hba1c");
    expect(momMeasures.length).toBe(0);
    expect(ownerMeasures.length).toBe(0);

    // Deleting dad cleans up records
    await store.deleteProfile(owner.id, dad.id);
    const remaining = await store.listProfiles(owner.id);
    expect(remaining.length).toBe(1);
    expect(remaining[0].name).toBe("Mom");

    store.close();
  });

  it("manages family profiles over HTTP routes with session auth", async () => {
    const storageDir = path.join(tempDir, "server-storage");
    await fs.mkdir(storageDir, { recursive: true });

    server = await startTestServer({ storageDir });
    const owner = await setupOwner(server, { name: "Alice", pin: "1234" });
    const sessionId = await login(server, { userId: owner.id, pin: "1234" });

    // GET /api/profiles -> initially only owner (Self)
    const res1 = await server.request("/api/profiles", {
      headers: { "x-session-id": sessionId }
    });
    expect(res1.status).toBe(200);
    const data1 = await res1.json();
    expect(data1.profiles.length).toBe(1);
    expect(data1.profiles[0].isSelf).toBe(true);
    expect(data1.profiles[0].name).toBe("Alice");

    // POST /api/profiles -> create Dad profile without PIN
    const res2 = await server.request("/api/profiles", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": sessionId
      },
      body: JSON.stringify({ name: "Dad", relationship: "Father" })
    });
    expect(res2.status).toBe(201);
    const data2 = await res2.json();
    expect(data2.profile.name).toBe("Dad");
    const dadId = data2.profile.id;

    // GET /api/profiles -> includes Dad
    const res3 = await server.request("/api/profiles", {
      headers: { "x-session-id": sessionId }
    });
    const data3 = await res3.json();
    expect(data3.profiles.length).toBe(2);

    // DELETE /api/profiles/:id -> removes Dad
    const res4 = await server.request(`/api/profiles/${dadId}`, {
      method: "DELETE",
      headers: { "x-session-id": sessionId }
    });
    expect(res4.status).toBe(200);

    const res5 = await server.request("/api/profiles", {
      headers: { "x-session-id": sessionId }
    });
    const data5 = await res5.json();
    expect(data5.profiles.length).toBe(1);
  });
});
