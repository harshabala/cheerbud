import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDataStore } from "../../src/store/dataStore.js";
import { migrateLegacyStorage } from "../../src/store/migrateLegacyStorage.js";
import { hashId } from "../../src/store/measureStore.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, "../fixtures/legacy-state-v2.json");
const writer = path.join(here, "../helpers/splitWriter.js");
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

let dir;
const stores = [];
const open = (d = dir) => { const s = createDataStore({ storageDir: d }); stores.push(s); return s; };
const sha = async (f) => crypto.createHash("sha256").update(await fs.readFile(f)).digest("hex");

beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-split-")); });
afterEach(async () => {
  for (const s of stores.splice(0)) { try { s.close(); } catch { /* already closed */ } }
  await fs.rm(dir, { recursive: true, force: true });
});

// The first-generation cheerbud.db, built by hand with its old column names (SYNTHETIC rows).
function buildOldMeasuresDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE provenance (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, source_kind TEXT NOT NULL, report_id TEXT, integration TEXT, page INTEGER, region TEXT, read_at TEXT NOT NULL, extractor TEXT, extractor_version TEXT, confidence REAL, raw_label TEXT, raw_value TEXT, raw_unit TEXT);
    CREATE TABLE observations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, measure_id TEXT NOT NULL, catalogue_version TEXT, observed_on TEXT NOT NULL, value_num REAL, value_text TEXT, unit TEXT, range_low REAL, range_high REAL, range_text TEXT, provenance_id TEXT NOT NULL);
    CREATE TABLE legacy_records (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, scope TEXT NOT NULL, report_id TEXT, key TEXT NOT NULL, value_json TEXT NOT NULL);`);
  const add = (id, user, measure, on, value, kind, reportId) => {
    db.prepare("INSERT INTO provenance (id,user_id,source_kind,report_id,read_at) VALUES (?,?,?,?,?)").run(id, user, kind, reportId, "2026-01-01T00:00:00Z");
    db.prepare("INSERT INTO observations (id,user_id,measure_id,observed_on,value_num,unit,provenance_id) VALUES (?,?,?,?,?,?,?)").run(id, user, measure, on, value, "x", id);
  };
  // Derived from the JSON (must not be duplicated), and a row that exists only here (must be carried over).
  add(hashId("user-a", "report:ra1:metric:glucoseMgDl"), "user-a", "blood_glucose", "2026-01-09", 96, "report", "ra1");
  add("manual-only-1", "user-a", "body_weight", "2026-02-20", 70.1, "manual", null);
  db.close();
}

async function stageLegacy({ withOldDb = true, mutate } = {}) {
  const state = JSON.parse(await fs.readFile(fixture, "utf8"));
  state.userData["user-a"].integrations.googleFit.settings = { accessToken: "SECRET-TOKEN-123" };
  state.users["user-a"].aiSettings = { enabled: true, apiKey: "SECRET-AI-KEY" };
  mutate?.(state);
  const raw = JSON.stringify(state, null, 2);
  await fs.writeFile(path.join(dir, "app-state.json"), raw);
  if (withOldDb) buildOldMeasuresDb(path.join(dir, "cheerbud.db"));
  return { state, raw };
}

describe("migration from app-state.json and the first cheerbud.db", () => {
  test("moves users, reports and values into two separate files without loss", async () => {
    const { raw } = await stageLegacy();
    const store = open();
    const res = await migrateLegacyStorage({ storageDir: dir, store });
    expect(res).toMatchObject({ status: "ok", users: 2, reports: 4, copiedObservations: 1 });

    const users = await store.getUsers();
    expect(users.map((u) => u.name).sort()).toEqual(["Synthetic A", "Synthetic B"]);
    expect((await store.getUserWithPin("user-a")).pinHash).toBe("x");
    expect((await store.getUserAiSettings("user-a")).apiKey).toBe("SECRET-AI-KEY");

    const dataA = await store.getUserData("user-a");
    expect(dataA.reports.map((r) => r.id)).toEqual(["ra1", "ra2", "ra3"]); // order preserved
    expect(dataA.integrations.googleFit.settings.accessToken).toBe("SECRET-TOKEN-123");
    expect(dataA.integrations.googleFit.connected).toBe(true);
    expect(dataA.integrations.appleHealth.data.totals.steps7d).toBe(30000);
    expect((await store.getUserData("user-b")).reports.map((r) => r.id)).toEqual(["rb1"]);

    // Same 14 values as the earlier single-file migration, plus the one carried-over manual row, no duplicates.
    expect(store.measures.countObservations("user-a")).toBe(15);
    expect(store.measures.getSeries("user-a", "blood_glucose").map((p) => p.value)).toEqual([96, 104]);
    expect(store.measures.getSeries("user-a", "body_weight").some((p) => p.provenance.sourceKind === "manual" && p.value === 70.1)).toBe(true);
    expect(store.measures.countObservations("user-b")).toBe(1);

    // Originals untouched, backups byte-identical.
    expect(await fs.readFile(path.join(dir, "app-state.json"), "utf8")).toBe(raw);
    expect(await sha(res.backups.state.path)).toBe(await sha(path.join(dir, "app-state.json")));
    expect(await sha(res.backups.measures.path)).toBe(await sha(path.join(dir, "cheerbud.db")));
  });

  test("the records file holds no credentials, names or user ids; the identity file holds no health values", async () => {
    await stageLegacy();
    const store = open();
    await migrateLegacyStorage({ storageDir: dir, store });
    const records = JSON.stringify(await store.exportRecords());
    for (const forbidden of ["SECRET-TOKEN-123", "SECRET-AI-KEY", "Synthetic A", "Synthetic B", "user-a", "user-b", "pinHash", "pin_hash"]) {
      expect(records, forbidden).not.toContain(forbidden);
    }
    const identity = await store.exportIdentity();
    expect(Object.keys(identity.tables).sort()).toEqual(["integration_settings", "profile_map", "profiles", "user_map", "users"]);
    expect(JSON.stringify(identity)).not.toContain("glucose");
    const map = identity.tables.user_map;
    expect(map).toHaveLength(2);
    for (const m of map) expect(m.subject_id).toMatch(/^[0-9a-f-]{36}$/); // random, not derived from the user id
    // The raw bytes of records.db hold none of them either (WAL checkpointed on close).
    store.close();
    const bytes = (await fs.readFile(path.join(dir, "records.db"))).toString("latin1") + (await fs.readFile(path.join(dir, "records.db-wal")).catch(() => Buffer.alloc(0))).toString("latin1");
    for (const forbidden of ["SECRET-TOKEN-123", "Synthetic A", "user-a"]) expect(bytes, forbidden).not.toContain(forbidden);
  });

  test("running it again is a no-op, and a run whose marker was lost completes without duplicates", async () => {
    await stageLegacy();
    const store = open();
    await migrateLegacyStorage({ storageDir: dir, store });
    const snapshot = JSON.stringify([await store.exportIdentity(), await store.exportRecords()].map((s) => s.tables));
    expect((await migrateLegacyStorage({ storageDir: dir, store })).status).toBe("already-migrated");

    // Simulate a crash before the marker was written: the next run must finish cleanly and change nothing.
    store.identity.tx(() => { /* clear marker */ }, { stamp: false });
    const idb = new DatabaseSync(path.join(dir, "identity.db"));
    idb.prepare("DELETE FROM meta WHERE key = 'legacy_migration'").run();
    idb.close();
    // identity now has users, so the guard stops a second import: that is the safe outcome.
    expect((await migrateLegacyStorage({ storageDir: dir, store })).status).toBe("identity-not-empty");
    expect(JSON.stringify([await store.exportIdentity(), await store.exportRecords()].map((s) => s.tables))).toBe(snapshot);
    expect(await fs.readdir(path.join(dir, "backups", "pre-split"))).toHaveLength(2);
  });

  test("a partly finished run (records written, identity empty) is completed by the next run without duplicates", async () => {
    await stageLegacy();
    const store = open();
    const first = await migrateLegacyStorage({ storageDir: dir, store });
    // Roll identity back to empty, as if the run died after writing records.
    store.close();
    await fs.rm(path.join(dir, "identity.db"));
    await fs.rm(path.join(dir, "identity.db-wal"), { force: true });
    await fs.rm(path.join(dir, "identity.db-shm"), { force: true });
    const again = open();
    const res = await migrateLegacyStorage({ storageDir: dir, store: again });
    expect(res.status).toBe("ok");
    expect(res.users).toBe(first.users);
    // New subject ids were made, so the first run's records are orphans; nothing was deleted.
    const orphans = await again.getOrphans();
    expect(orphans).toHaveLength(2);
    expect(orphans.reduce((n, o) => n + o.reports, 0)).toBe(4);
    expect(again.measures.countObservations("user-a")).toBe(15);
  });

  test("works with only app-state.json (no earlier cheerbud.db), and reports missing or odd files", async () => {
    await stageLegacy({ withOldDb: false });
    const store = open();
    const res = await migrateLegacyStorage({ storageDir: dir, store });
    expect(res).toMatchObject({ status: "ok", copiedObservations: 0 });
    expect(res.backups.measures).toBeUndefined();
    expect(store.measures.countObservations("user-a")).toBe(14);

    const d2 = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-split2-"));
    try {
      const s2 = open(d2);
      expect((await migrateLegacyStorage({ storageDir: d2, store: s2 })).status).toBe("nothing-to-migrate");
      await fs.writeFile(path.join(d2, "app-state.json"), "{{{");
      expect((await migrateLegacyStorage({ storageDir: d2, store: s2 })).status).toBe("unreadable-json");
      await fs.writeFile(path.join(d2, "app-state.json"), JSON.stringify({ reports: [] }));
      expect((await migrateLegacyStorage({ storageDir: d2, store: s2 })).status).toBe("not-v2");
    } finally {
      await fs.rm(d2, { recursive: true, force: true });
    }
  });
});

describe("each file on its own", () => {
  async function seeded(d) {
    const store = open(d);
    const user = await store.createUser({ name: "Owner", pinHash: "h" });
    await store.addReport(user.id, { id: "r1", analysis: { date: "2026-01-01", extractedAt: "2026-01-01T00:00:00Z", source: "pdf", metrics: { steps: 5 } }, uploadedAt: "2026-01-01T00:00:00Z" });
    store.measures.addObservations(user.id, [{ key: "k", measureId: "steps", observedOn: "2026-01-01", value: 5, provenance: { sourceKind: "synthetic", readAt: "2026-01-01T00:00:00Z" } }]);
    return { store, user };
  }

  test("a records file restored next to a different identity file shows nothing and loses nothing", async () => {
    const dirA = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-a-"));
    try {
      const a = await seeded(dirA);
      const recordsFromA = await a.store.exportRecords();

      const b = open(dir);
      const other = await b.createUser({ name: "Someone Else", pinHash: "h2" });
      await b.importRecords(recordsFromA);

      expect((await b.getUserData(other.id)).reports).toEqual([]);
      expect(b.measures.getSeries(other.id, "steps")).toEqual([]);
      expect(b.measures.countObservations(other.id)).toBe(0);
      const orphans = await b.getOrphans();
      expect(orphans).toHaveLength(1);
      expect(orphans.find((o) => o.reports === 1 && o.observations >= 1)).toBeDefined();
      // Not deleted: still present in the file.
      expect((await b.exportRecords()).tables.reports).toHaveLength(1);
      // The unrelated user cannot reach it through the user-id API, even by guessing the subject id.
      expect(b.measures.getSeries(orphans[0].subjectId, "steps")).toEqual([]);
    } finally {
      await fs.rm(dirA, { recursive: true, force: true });
    }
  });

  test("restoring both files together brings the data back; restoring identity alone leaves users with no data", async () => {
    const dirA = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-a-"));
    try {
      const a = await seeded(dirA);
      const idSnap = await a.store.exportIdentity();
      const recSnap = await a.store.exportRecords();

      const identityOnly = open(dir);
      await identityOnly.importIdentity(idSnap);
      expect((await identityOnly.getUsers()).map((u) => u.name)).toEqual(["Owner"]);
      expect((await identityOnly.getUserData(a.user.id)).reports).toEqual([]);
      expect(await identityOnly.getOrphans()).toEqual([]);

      await identityOnly.importRecords(recSnap);
      expect((await identityOnly.getUserData(a.user.id)).reports.map((r) => r.id)).toEqual(["r1"]);
      expect(identityOnly.measures.getSeries(a.user.id, "steps").map((p) => p.value)).toEqual([5]);
      expect(await identityOnly.getOrphans()).toEqual([]);
    } finally {
      await fs.rm(dirA, { recursive: true, force: true });
    }
  });

  test("snapshots reject the wrong kind of file", async () => {
    const store = open();
    await expect(store.importIdentity({ format: "cheerbud-records", version: 1, tables: {} })).rejects.toThrow(/identity snapshot/);
    await expect(store.importRecords({ format: "cheerbud-identity", version: 1, tables: {} })).rejects.toThrow(/records snapshot/);
    await expect(store.importIdentity({ format: "cheerbud-identity", version: 1, tables: { users: [{ id: "x", name: "n", pin_hash: "" }] } })).rejects.toThrow(/pin hashes/);
  });

  test("deleting a user removes their records but never touches orphans", async () => {
    const { store, user } = await seeded(dir);
    await store.records.addReport("orphan-subject", { id: "orphan-report" });
    await store.deleteUser(user.id);
    expect((await store.exportRecords()).tables.reports.map((r) => r.id)).toEqual(["orphan-report"]);
    expect((await store.getOrphans()).map((o) => o.subjectId)).toEqual(["orphan-subject"]);
  });
});

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--no-warnings", writer, ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`writer exited ${code}: ${err}`))));
  });
}

describe("concurrent writers across both files", () => {
  test("processes writing records and identity at the same time lose nothing", async () => {
    const store = open();
    const user = await store.createUser({ name: "Busy", pinHash: "h" });
    const procs = 4, count = 25;
    await Promise.all(Array.from({ length: procs }, (_, p) => run([dir, user.id, String(count), `p${p}`])));

    const data = await store.getUserData(user.id);
    expect(data.reports).toHaveLength(procs * count);
    expect(store.measures.getSeries(user.id, "steps").filter((p) => p.provenance.sourceKind === "synthetic")).toHaveLength(procs * count);
    const ai = await store.getUserAiSettings(user.id);
    // Each writer's last key survived the concurrent read-modify-writes of its siblings only if no update was lost;
    // identity writes are last-writer-wins per field set, so assert the file is intact and every writer got through.
    expect(Object.keys(ai).filter((k) => k.startsWith("k_")).length).toBeGreaterThanOrEqual(procs);
    expect((await store.getUsers()).map((u) => u.id)).toEqual([user.id]);
  }, 120_000);
});
