import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMeasureStore } from "../../src/store/measureStore.js";
import { migrateJsonToDb, reconcileState } from "../../src/store/migrateJsonToDb.js";
import { observationsFromReport } from "../../src/store/reportObservations.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(here, "../fixtures/legacy-state-v2.json");
const writer = path.join(here, "../helpers/measureWriter.js");
let dir;
let store;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-measures-"));
  store = await createMeasureStore({ dbPath: path.join(dir, "cheerbud.db") });
});
afterEach(async () => {
  store.close();
  await fs.rm(dir, { recursive: true, force: true });
});

const prov = { sourceKind: "synthetic", readAt: "2026-03-01T00:00:00.000Z" };

describe("measure store", () => {
  test("a value comes back with its provenance, and a series is in date order", () => {
    store.addObservations("u1", [
      { key: "a", measureId: "hba1c", observedOn: "2026-02-01", value: 5.9, unit: "%", range: { low: 4, high: 5.6, text: "4.0 - 5.6" },
        provenance: { sourceKind: "report", reportId: "r2", page: 2, region: { x: 1, y: 2, w: 3, h: 4 }, readAt: "2026-02-02T00:00:00Z", extractor: "x", extractorVersion: "1", confidence: 0.9, rawLabel: "HbA1c", rawValue: "5.9", rawUnit: "%" } },
      { key: "b", measureId: "hba1c", observedOn: "2026-01-01", value: 5.5, unit: "%", provenance: { ...prov, sourceKind: "report", reportId: "r1" } }
    ]);
    const s = store.getSeries("u1", "hba1c");
    expect(s.map((p) => p.value)).toEqual([5.5, 5.9]);
    expect(s[1].range).toEqual({ low: 4, high: 5.6, text: "4.0 - 5.6" });
    expect(s[1].provenance).toMatchObject({ reportId: "r2", page: 2, region: { x: 1, y: 2, w: 3, h: 4 }, confidence: 0.9, rawLabel: "HbA1c" });
    expect(s[0].range).toBeNull();
  });

  test("rows without a value or provenance are refused, and the whole batch rolls back", () => {
    const good = { key: "g", measureId: "steps", observedOn: "2026-03-01", value: 1, provenance: prov };
    expect(() => store.addObservations("u1", [good, { ...good, key: "x", value: undefined }])).toThrow();
    expect(() => store.addObservations("u1", [{ ...good, key: "y", provenance: {} }])).toThrow();
    expect(() => store.addObservations("u1", [{ ...good, key: "z", provenance: { ...prov, confidence: 7 } }])).toThrow();
    expect(store.countObservations()).toBe(0);
  });

  test("users are separated", () => {
    store.addObservations("u1", [{ key: "a", measureId: "steps", observedOn: "2026-03-01", value: 1, provenance: prov }]);
    store.addObservations("u2", [{ key: "a", measureId: "steps", observedOn: "2026-03-01", value: 2, provenance: prov }]);
    expect(store.getSeries("u1", "steps").map((p) => p.value)).toEqual([1]);
    expect(store.getSeries("u2", "steps").map((p) => p.value)).toEqual([2]);
    store.deleteUserData("u1");
    expect(store.countObservations("u1")).toBe(0);
    expect(store.countObservations("u2")).toBe(1);
  });

  test("readings run through the catalogue; unrecognised rows are kept, not guessed", () => {
    const { observations, legacy } = observationsFromReport({
      id: "r9", uploadedAt: "2026-03-05T00:00:00Z",
      analysis: { extractedAt: "2026-03-05T00:00:01Z", source: "pdf", date: "2026-03-04", metrics: {}, readings: [
        { label: "Platelet Count", value: "2.5", unit: "Lakhs/cumm", page: 1, region: { x: 0, y: 0, w: 1, h: 1 }, confidence: 0.8, range: { low: 1.5, high: 4.1, text: "1.5-4.1" } },
        { label: "Zorp", value: 3, unit: "mg/dL" },
        { label: "Urine Protein", value: "Trace", unit: "" }
      ] }
    });
    expect(observations).toHaveLength(2);
    expect(observations[0]).toMatchObject({ measureId: "platelet_count", value: 250, unit: "10^3/uL", range: { low: 1.5, high: 4.1 } });
    expect(observations[0].provenance).toMatchObject({ page: 1, confidence: 0.8, rawValue: "2.5", rawUnit: "Lakhs/cumm" });
    expect(observations[1]).toMatchObject({ measureId: "urine_protein", valueText: "Trace" });
    expect(legacy).toEqual([expect.objectContaining({ scope: "report.unrecognised_reading", key: "reading:1" })]);
  });
});

describe("migration from the old JSON format", () => {
  async function setup() {
    await fs.copyFile(fixturePath, path.join(dir, "app-state.json"));
    return fs.readFile(fixturePath, "utf8");
  }

  test("imports every value, keeps unmapped data, backs up the JSON and leaves it untouched", async () => {
    const original = await setup();
    const res = await migrateJsonToDb({ storageDir: dir, measureStore: store });
    expect(res.status).toBe("ok");

    // user-a: report 1 -> 5 values (glucose, weight, hr, bp x2); report 2 -> 5; apple health -> 4. Report-derived google fit is not re-counted.
    expect(store.countObservations("user-a")).toBe(14);
    expect(store.countObservations("user-b")).toBe(1);

    const glucose = store.getSeries("user-a", "blood_glucose");
    expect(glucose.map((p) => [p.observedOn, p.value, p.unit])).toEqual([["2026-01-09", 96, "mg/dL"], ["2026-02-09", 104, "mg/dL"]]);
    expect(glucose[0].provenance).toMatchObject({ sourceKind: "report", reportId: "ra1", extractor: "pdf", extractorVersion: "2.0", readAt: "2026-01-10T08:00:05.000Z", confidence: null, page: null, region: null });
    expect(store.getSeries("user-a", "bp_systolic")[0].value).toBe(118);
    expect(store.getSeries("user-a", "bp_diastolic")[0].value).toBe(76);
    expect(store.getSeries("user-a", "sleep_duration")[0].value).toBe(7.5);
    expect(store.getSeries("user-a", "steps").map((p) => [p.observedOn, p.value])).toEqual([["2026-02-09", 8123], ["2026-02-10", 9000], ["2026-02-11", 7000]]);
    expect(store.getSeries("user-a", "steps")[1].provenance).toMatchObject({ sourceKind: "integration", integration: "appleHealth" });
    expect(store.getSeries("user-b", "blood_glucose").map((p) => p.value)).toEqual([130]);
    expect(store.getSeries("user-b", "steps")).toEqual([]);

    const legacy = store.getLegacyRecords("user-a");
    expect(legacy.find((l) => l.key === "mysteryMetric")).toMatchObject({ reportId: "ra1", value: 7 });
    expect(legacy.map((l) => `${l.scope}:${l.key}`)).toEqual(expect.arrayContaining(["integration.derived:googleFit", "integration.raw:appleHealth"]));
    expect(legacy.find((l) => l.scope === "integration.raw").value.data.totals.steps7d).toBe(30000);

    // Every provenance row is present: one per observation.
    expect(store.countObservations()).toBe(15);

    expect(await fs.readFile(path.join(dir, "app-state.json"), "utf8")).toBe(original);
    expect(await fs.readFile(res.backupPath, "utf8")).toBe(original);
  });

  test("running it twice changes nothing and adds no second backup", async () => {
    await setup();
    const first = await migrateJsonToDb({ storageDir: dir, measureStore: store });
    const snapshot = JSON.stringify(["user-a", "user-b"].map((u) => [store.getSeries(u, "blood_glucose"), store.getSeries(u, "steps"), store.getLegacyRecords(u)]));
    const second = await migrateJsonToDb({ storageDir: dir, measureStore: store });
    expect(second.inserted).toBe(0);
    expect(second.legacy).toBe(0);
    expect(second.skipped).toBe(first.inserted);
    expect(store.countObservations()).toBe(15);
    expect(JSON.stringify(["user-a", "user-b"].map((u) => [store.getSeries(u, "blood_glucose"), store.getSeries(u, "steps"), store.getLegacyRecords(u)]))).toBe(snapshot);
    expect(await fs.readdir(path.join(dir, "backups", "pre-sqlite"))).toHaveLength(1);
  });

  test("a second run after the JSON gained a report only adds that report", async () => {
    await setup();
    await migrateJsonToDb({ storageDir: dir, measureStore: store });
    const state = JSON.parse(await fs.readFile(path.join(dir, "app-state.json"), "utf8"));
    state.userData["user-b"].reports.push({ id: "rb2", uploadedAt: "2026-03-01T00:00:00Z", analysis: { extractedAt: "2026-03-01T00:00:01Z", source: "pdf", date: "2026-03-01", metrics: { glucoseMgDl: 99 } } });
    await fs.writeFile(path.join(dir, "app-state.json"), JSON.stringify(state));
    const res = await migrateJsonToDb({ storageDir: dir, measureStore: store });
    expect(res.inserted).toBe(1);
    expect(store.getSeries("user-b", "blood_glucose").map((p) => p.value)).toEqual([130, 99]);
    expect(await fs.readdir(path.join(dir, "backups", "pre-sqlite"))).toHaveLength(2);
  });

  test("missing, corrupt and non-v2 JSON are reported, not thrown", async () => {
    expect((await migrateJsonToDb({ storageDir: dir, measureStore: store })).status).toBe("no-json");
    await fs.writeFile(path.join(dir, "app-state.json"), "{{{");
    expect((await migrateJsonToDb({ storageDir: dir, measureStore: store })).status).toBe("unreadable-json");
    await fs.writeFile(path.join(dir, "app-state.json"), JSON.stringify({ reports: [] }));
    expect((await migrateJsonToDb({ storageDir: dir, measureStore: store })).status).toBe("not-v2");
  });

  test("reconcile with prune drops data for deleted reports and users", async () => {
    await setup();
    await migrateJsonToDb({ storageDir: dir, measureStore: store });
    const state = JSON.parse(await fs.readFile(fixturePath, "utf8"));
    state.userData["user-a"].reports = state.userData["user-a"].reports.filter((r) => r.id !== "ra1");
    delete state.users["user-b"];
    const totals = reconcileState(store, state, { prune: true });
    expect(totals.pruned).toBeGreaterThan(0);
    expect(store.getSeries("user-a", "blood_glucose").map((p) => p.value)).toEqual([104]);
    expect(store.countObservations("user-b")).toBe(0);
  });
});

function runWriter(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--no-warnings", writer, ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`writer exited ${code}: ${err}`))));
  });
}

describe("concurrent writes", () => {
  test("many in-process writers lose nothing", async () => {
    await Promise.all(Array.from({ length: 200 }, (_, i) => Promise.resolve().then(() =>
      store.addObservations("u1", [{ key: `p:${i}`, measureId: "steps", observedOn: "2026-03-01", value: i, provenance: prov }]))));
    expect(store.countObservations("u1")).toBe(200);
  });

  test("several processes writing the same database at once lose nothing and never see SQLITE_BUSY", async () => {
    const dbPath = store.dbPath;
    const procs = 5, txs = 40, per = 5;
    await Promise.all(Array.from({ length: procs }, (_, p) => runWriter([dbPath, "u1", String(txs), String(per), `proc${p}`])));
    // This process also writes and reads meanwhile-completed data.
    expect(store.countObservations("u1")).toBe(procs * txs * per);
    const values = store.getSeries("u1", "steps");
    expect(new Set(values.map((v) => v.id)).size).toBe(procs * txs * per);
    for (let p = 0; p < procs; p++) expect(values.filter((v) => v.provenance.rawLabel === `proc${p}`)).toHaveLength(txs * per);
  }, 60_000);

  test("two processes inserting the same keys end with one copy of each", async () => {
    await Promise.all([runWriter([store.dbPath, "u1", "20", "5", "same"]), runWriter([store.dbPath, "u1", "20", "5", "same"])]);
    expect(store.countObservations("u1")).toBe(100);
  }, 60_000);
});
