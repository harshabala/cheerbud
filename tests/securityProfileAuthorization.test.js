import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createTempDir, startTestServer, setupOwner, login } from "./helpers/testServer.js";
import { resolveUploadDestination } from "../src/routes/reports.js";

describe("security: SEC-CB-01 profile authorization and SEC-CB-02 upload isolation", () => {
  let tempDir;
  let server;

  beforeEach(async () => {
    tempDir = await createTempDir("cheerbud-sec-auth-");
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

  it("SEC-CB-01: prevents cross-user access to profile reports, dashboard, and measures", async () => {
    const storageDir = path.join(tempDir, "storage");
    await fs.mkdir(storageDir, { recursive: true });

    server = await startTestServer({ storageDir });

    // 1. Setup Alice (owner/admin)
    const alice = await setupOwner(server, { name: "Alice", pin: "1234" });
    const aliceSession = await login(server, { userId: alice.id, pin: "1234" });

    // 2. Alice creates a family profile for Dad
    const profileRes = await server.request("/api/profiles", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": aliceSession
      },
      body: JSON.stringify({ name: "Alice Dad", relationship: "Father" })
    });
    expect(profileRes.status).toBe(201);
    const { profile: aliceDad } = await profileRes.json();
    expect(aliceDad.id).toBeDefined();

    // 3. Create Bob as another user
    const createBobRes = await server.request("/api/users", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": aliceSession
      },
      body: JSON.stringify({ name: "Bob", pin: "5678" })
    });
    expect(createBobRes.status).toBe(201);
    const { user: bob } = await createBobRes.json();
    const bobSession = await login(server, { userId: bob.id, pin: "5678" });

    // 4. Bob tries to access Alice's Dad's dashboard -> must be 403 Forbidden
    const bobDashQuery = await server.request(`/api/dashboard?profileId=${aliceDad.id}`, {
      headers: { "x-session-id": bobSession }
    });
    expect(bobDashQuery.status).toBe(403);

    const bobDashHeader = await server.request("/api/dashboard", {
      headers: {
        "x-session-id": bobSession,
        "x-profile-id": aliceDad.id
      }
    });
    expect(bobDashHeader.status).toBe(403);

    // 5. Bob tries to access Alice's Dad's reports list -> must be 403 Forbidden
    const bobReportsQuery = await server.request(`/api/reports?profileId=${aliceDad.id}`, {
      headers: { "x-session-id": bobSession }
    });
    expect(bobReportsQuery.status).toBe(403);

    // 6. Bob tries to access Alice's Dad's changes and measures -> must be 403 Forbidden
    const bobChanges = await server.request(`/api/changes?profileId=${aliceDad.id}`, {
      headers: { "x-session-id": bobSession }
    });
    expect(bobChanges.status).toBe(403);

    const bobMeasures = await server.request(`/api/measures?profileId=${aliceDad.id}`, {
      headers: { "x-session-id": bobSession }
    });
    expect(bobMeasures.status).toBe(403);

    // 7. Bob tries to upload into Alice's Dad's profile -> must be 403 Forbidden
    const form = new FormData();
    form.append("report", new Blob(["%PDF-1.4 dummy"], { type: "application/pdf" }), "doc.pdf");
    form.append("profileId", aliceDad.id);

    const bobUpload = await server.request("/api/reports/upload", {
      method: "POST",
      headers: { "x-session-id": bobSession },
      body: form
    });
    expect(bobUpload.status).toBe(403);

    // 8. Bob tries to query Alice's root user ID directly -> must be 403 Forbidden
    const bobAliceDash = await server.request(`/api/dashboard?profileId=${alice.id}`, {
      headers: { "x-session-id": bobSession }
    });
    expect(bobAliceDash.status).toBe(403);

    // 9. Alice accessing her own family profile -> must succeed (200 OK)
    const aliceDash = await server.request(`/api/dashboard?profileId=${aliceDad.id}`, {
      headers: { "x-session-id": aliceSession }
    });
    expect(aliceDash.status).toBe(200);

    const aliceReports = await server.request(`/api/reports?profileId=${aliceDad.id}`, {
      headers: { "x-session-id": aliceSession }
    });
    expect(aliceReports.status).toBe(200);

    const aliceChanges = await server.request(`/api/changes?profileId=${aliceDad.id}`, {
      headers: { "x-session-id": aliceSession }
    });
    expect(aliceChanges.status).toBe(200);

    const aliceMeasures = await server.request(`/api/measures?profileId=${aliceDad.id}`, {
      headers: { "x-session-id": aliceSession }
    });
    expect(aliceMeasures.status).toBe(200);
  });

  it("SEC-CB-02: multer destination uses only req.userId and never x-user-id header fallback", async () => {
    const uploadsDir = "/var/data/uploads";
    // Unit assertion: resolveUploadDestination ignores x-user-id header completely
    expect(resolveUploadDestination({ userId: "alice", headers: { "x-user-id": "target-user" } }, uploadsDir))
      .toBe(path.join(uploadsDir, "alice"));
    expect(resolveUploadDestination({ headers: { "x-user-id": "target-user" } }, uploadsDir))
      .toBeNull();

    // Integration assertion: server upload with x-user-id set stores file only in caller's folder
    const storageDir = path.join(tempDir, "storage");
    await fs.mkdir(storageDir, { recursive: true });

    server = await startTestServer({ storageDir });
    const alice = await setupOwner(server, { name: "Alice", pin: "1234" });
    const aliceSession = await login(server, { userId: alice.id, pin: "1234" });

    const createBobRes = await server.request("/api/users", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": aliceSession
      },
      body: JSON.stringify({ name: "Bob", pin: "5678" })
    });
    const { user: bob } = await createBobRes.json();
    const bobSession = await login(server, { userId: bob.id, pin: "5678" });

    const form = new FormData();
    form.append("report", new Blob(["%PDF-1.4 dummy"], { type: "application/pdf" }), "doc.pdf");

    const uploadRes = await server.request("/api/reports/upload", {
      method: "POST",
      headers: {
        "x-session-id": bobSession,
        "x-user-id": alice.id
      },
      body: form
    });
    expect(uploadRes.status).toBe(201);

    const uploadsBase = path.join(storageDir, "uploads");
    const aliceUploads = path.join(uploadsBase, alice.id);
    const bobUploads = path.join(uploadsBase, bob.id);

    let aliceDirHasFiles = false;
    try {
      const files = await fs.readdir(aliceUploads);
      aliceDirHasFiles = files.length > 0;
    } catch {
      aliceDirHasFiles = false;
    }
    expect(aliceDirHasFiles).toBe(false);

    const bobFiles = await fs.readdir(bobUploads);
    expect(bobFiles.length).toBe(1);
  });

  it("SEC-CB-02: an unauthenticated upload is rejected before anything is written to disk", async () => {
    const storageDir = path.join(tempDir, "storage");
    await fs.mkdir(storageDir, { recursive: true });

    server = await startTestServer({ storageDir });
    const alice = await setupOwner(server, { name: "Alice", pin: "1234" });

    const uploadsBase = path.join(storageDir, "uploads");
    const listUploads = async () => {
      try {
        return await fs.readdir(uploadsBase, { recursive: true });
      } catch {
        return [];
      }
    };
    const before = await listUploads();

    for (const headers of [{}, { "x-user-id": alice.id }, { "x-session-id": "not-a-real-session", "x-user-id": alice.id }]) {
      const form = new FormData();
      form.append("report", new Blob(["%PDF-1.4 dummy"], { type: "application/pdf" }), "doc.pdf");
      form.append("profileId", alice.id);

      const res = await server.request("/api/reports/upload", { method: "POST", headers, body: form });
      expect(res.status).toBe(401);
    }

    expect(await listUploads()).toEqual(before);
    expect(before.filter((name) => name.includes("default"))).toEqual([]);
  });

  it("the public login user list and user endpoints never expose stored AI keys or insights", async () => {
    const storageDir = path.join(tempDir, "storage");
    await fs.mkdir(storageDir, { recursive: true });

    server = await startTestServer({ storageDir });
    const alice = await setupOwner(server, { name: "Alice", pin: "1234" });
    const aliceSession = await login(server, { userId: alice.id, pin: "1234" });

    const secret = "sk-test-not-a-real-key-0123456789";
    const saved = await server.request("/api/insights/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-session-id": aliceSession },
      body: JSON.stringify({ enabled: true, provider: "openai", apiKey: secret })
    });
    expect(saved.status).toBe(200);

    // Unauthenticated: only what the login picker needs.
    const publicList = await server.request("/api/auth/users");
    expect(publicList.status).toBe(200);
    const publicBody = await publicList.json();
    expect(publicBody.users).toEqual([{ id: alice.id, name: "Alice", isAdmin: true }]);

    for (const pathname of ["/api/users", "/api/users/me"]) {
      const res = await server.request(pathname, { headers: { "x-session-id": aliceSession } });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(secret);
      expect(text).not.toContain("aiSettings");
      expect(text).not.toContain("pinHash");
    }
  });
});
