import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMeasureStore } from "../src/store/measureStore.js";
import { buildSyntheticDemo } from "../src/devtools/syntheticDemo.js";
import { buildChanges } from "../src/services/changesService.js";
import { getCatalogue } from "../src/catalogue/index.js";

let dir, store;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-demo-")); store = await createMeasureStore({ dbPath: path.join(dir, "c.db") }); });
afterEach(async () => { store.close(); await fs.rm(dir, { recursive: true, force: true }); });

test("every demo row is labelled synthetic and uses a catalogue measure", () => {
  const rows = buildSyntheticDemo();
  const cat = getCatalogue();
  for (const r of rows) {
    expect(r.provenance.sourceKind).toBe("synthetic");
    expect(cat.getEntry(r.measureId), r.measureId).not.toBeNull();
    expect(cat.convertValue(r.measureId, r.value, r.unit)).toBe(r.value);
  }
});

test("the demo produces a what-changed view that is flagged synthetic", () => {
  store.addObservations("demo", buildSyntheticDemo());
  const c = buildChanges(store, "demo");
  expect(c.synthetic).toBe(true);
  expect(c.outsideRange.map((m) => m.measureId).sort()).toEqual(["hba1c", "vitamin_d_25oh"]);
  expect(c.measures.find((m) => m.measureId === "triglycerides").outOfRange).toBeNull();
  expect(c.measures.find((m) => m.measureId === "ldl_cholesterol")).toMatchObject({ delta: -7, outOfRange: null });
});
