import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createTempDir, startTestServer, setupOwner, login } from "./helpers/testServer.js";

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
});
