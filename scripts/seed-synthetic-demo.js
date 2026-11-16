// Usage: CHEERBUD_PEPPER=<any> node scripts/seed-synthetic-demo.js <empty-storage-dir>
// Creates a throwaway storage directory holding one demo user (PIN 1234) and SYNTHETIC
// readings, so the charts can be looked at without any real health data.
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createDataStore } from "../src/store/dataStore.js";
import { createMeasureStore } from "../src/store/measureStore.js";
import { hashPin } from "../src/auth/pin.js";
import { buildSyntheticDemo } from "../src/devtools/syntheticDemo.js";

const dir = process.argv[2] && path.resolve(process.argv[2]);
if (!dir) {
  console.error("Pass an empty storage directory to create.");
  process.exit(1);
}
if (existsSync(path.join(dir, "app-state.json")) || existsSync(path.join(dir, "cheerbud.db"))) {
  console.error("Refusing: that directory already holds CheerBud data.");
  process.exit(1);
}
await mkdir(dir, { recursive: true });
const pepper = process.env.CHEERBUD_PEPPER || "dev-pepper-change-in-production-32chars!";
const store = createDataStore({ storageDir: dir });
const user = await store.createUser({ name: "Synthetic Demo", pinHash: await hashPin("1234", pepper) });
const measures = await createMeasureStore({ dbPath: path.join(dir, "cheerbud.db") });
const res = measures.addObservations(user.id, buildSyntheticDemo());
measures.close();
console.log(`Seeded ${res.inserted} SYNTHETIC values for "Synthetic Demo" (PIN 1234) in ${dir}`);
