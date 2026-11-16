import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMeasureStore } from "../../src/store/measureStore.js";
import { buildChanges } from "../../src/services/changesService.js";

let dir, store;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-changes-"));
  store = await createMeasureStore({ dbPath: path.join(dir, "c.db") });
});
afterEach(async () => { store.close(); await fs.rm(dir, { recursive: true, force: true }); });

const add = (key, measureId, observedOn, value, range, sourceKind = "report") =>
  store.addObservations("u", [{ key, measureId, observedOn, value, unit: "mg/dL", range, provenance: { sourceKind, reportId: key, readAt: "2026-03-01T00:00:00Z" } }]);

test("reports the change from the previous value and flags only against the printed range", () => {
  add("a", "ldl_cholesterol", "2026-01-01", 120, { low: null, high: 100, text: "< 100" });
  add("b", "ldl_cholesterol", "2026-02-01", 90, { low: null, high: 100, text: "< 100" });
  add("c", "triglycerides", "2026-01-01", 200); // no printed range: never flagged
  add("d", "triglycerides", "2026-02-01", 400);
  add("e", "hba1c", "2026-02-01", 7.2, { low: 4, high: 5.6 });
  const c = buildChanges(store, "u");
  const ldl = c.measures.find((m) => m.measureId === "ldl_cholesterol");
  expect(ldl).toMatchObject({ delta: -30, deltaPercent: -25, outOfRange: null });
  expect(c.measures.find((m) => m.measureId === "triglycerides").outOfRange).toBeNull();
  expect(c.measures.find((m) => m.measureId === "hba1c")).toMatchObject({ delta: null, previous: null, outOfRange: "above" });
  expect(c.outsideRange.map((m) => m.measureId)).toEqual(["hba1c"]);
  expect(c.changed.map((m) => m.measureId)).toEqual(["triglycerides", "ldl_cholesterol"]);
  expect(c.synthetic).toBe(false);
});

test("marks the result synthetic when demo data is present", () => {
  add("a", "steps", "2026-01-01", 5, undefined, "synthetic");
  expect(buildChanges(store, "u").synthetic).toBe(true);
});
