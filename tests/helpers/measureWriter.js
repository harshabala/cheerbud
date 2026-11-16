// Child process for the concurrent-write test: node measureWriter.js <db> <user> <txCount> <perTx> <tag>
import { createMeasureStore } from "../../src/store/measureStore.js";

const [dbPath, userId, txCount, perTx, tag] = process.argv.slice(2);
const store = await createMeasureStore({ dbPath });
for (let t = 0; t < Number(txCount); t++) {
  const list = [];
  for (let i = 0; i < Number(perTx); i++) {
    list.push({
      key: `${tag}:${t}:${i}`, measureId: "steps", observedOn: "2026-03-01", value: t * 100 + i, unit: "steps",
      provenance: { sourceKind: "synthetic", readAt: "2026-03-01T00:00:00.000Z", rawLabel: tag }
    });
  }
  store.addObservations(userId, list);
}
store.close();
