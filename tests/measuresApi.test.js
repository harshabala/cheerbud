import { afterEach, describe, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { createTempDir, login, setupOwner, startTestServer } from "./helpers/testServer.js";

const dirs = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))); });

async function upload(server, sessionId, notes) {
  const form = new FormData();
  form.set("notes", notes);
  form.set("report", new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], "r.pdf", { type: "application/pdf" }));
  const res = await server.request("/api/reports/upload", { method: "POST", headers: { "x-session-id": sessionId }, body: form });
  expect(res.status).toBe(201);
  return (await res.json()).report;
}

describe("measure routes", () => {
  test("require a session", async () => {
    const storageDir = await createTempDir("cheerbud-measures-api-");
    dirs.push(storageDir);
    const server = await startTestServer({ storageDir });
    try {
      for (const p of ["/api/changes", "/api/measures", "/api/measures/steps/series"]) {
        expect((await server.request(p)).status).toBe(401);
      }
    } finally { await server.stop(); }
  });

  test("an uploaded report's values show up per user, with provenance, and vanish on delete", async () => {
    const storageDir = await createTempDir("cheerbud-measures-api-");
    dirs.push(storageDir);
    const server = await startTestServer({ storageDir });
    try {
      const owner = await setupOwner(server, { pin: "2468" });
      const sid = await login(server, { userId: owner.id, pin: "2468" });
      const report = await upload(server, sid, "steps 8000 calories 2100");
      const h = { "x-session-id": sid };

      const series = await (await server.request("/api/measures/steps/series", { headers: h })).json();
      expect(series.points).toHaveLength(1);
      expect(series.points[0]).toMatchObject({ value: 8000, unit: "steps", provenance: { sourceKind: "report", reportId: report.id, confidence: null } });
      const list = await (await server.request("/api/measures", { headers: h })).json();
      expect(list.measures.map((m) => m.measureId)).toEqual(expect.arrayContaining(["steps", "active_energy"]));

      // A second user sees nothing of the owner's data.
      const other = await (await server.request("/api/users", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ name: "Second", pin: "1357" }) })).json();
      const sid2 = await login(server, { userId: other.user.id, pin: "1357" });
      const theirs = await (await server.request("/api/measures/steps/series", { headers: { "x-session-id": sid2 } })).json();
      expect(theirs.points).toEqual([]);

      expect((await server.request("/api/measures/not_a_measure/series", { headers: h })).status).toBe(404);
      expect((await server.request("/api/measures/steps/series?from=yesterday", { headers: h })).status).toBe(400);

      await server.request(`/api/reports/${report.id}`, { method: "DELETE", headers: h });
      expect((await (await server.request("/api/measures/steps/series", { headers: h })).json()).points).toEqual([]);
    } finally { await server.stop(); }
  }, 15_000);
});

describe("orphaned records", () => {
  test("records with no mapped user are hidden from everyone, reported to the admin, and kept", async () => {
    const { createDataStore } = await import("../src/store/dataStore.js");
    const storageDir = await createTempDir("cheerbud-orphans-");
    dirs.push(storageDir);
    const pre = createDataStore({ storageDir });
    pre.records.addReport("orphan-subject-1", { id: "stray-report", analysis: {} });
    pre.close();

    const server = await startTestServer({ storageDir });
    try {
      const owner = await setupOwner(server, { pin: "2468" });
      const sid = await login(server, { userId: owner.id, pin: "2468" });
      const h = { "x-session-id": sid };
      const dash = await (await server.request("/api/dashboard", { headers: h })).json();
      expect(dash.reports).toEqual([]);
      const status = await (await server.request("/api/storage/status", { headers: h })).json();
      expect(status.orphanedRecordSets).toEqual([{ subjectId: "orphan-subject-1", reports: 1, observations: 0 }]);
      const exported = await (await server.request("/api/export", { headers: h })).json();
      expect(exported.records.tables.reports.map((r) => r.id)).toEqual(["stray-report"]);
    } finally { await server.stop(); }
  });
});
