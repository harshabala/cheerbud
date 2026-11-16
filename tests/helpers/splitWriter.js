// Child process for the cross-file concurrency test: node splitWriter.js <storageDir> <userId> <count> <tag>
// Each loop writes to records.db (a report and its values) and to identity.db (AI settings).
import { createDataStore } from "../../src/store/dataStore.js";

const [storageDir, userId, count, tag] = process.argv.slice(2);
const store = createDataStore({ storageDir });
for (let i = 0; i < Number(count); i++) {
  await store.addReport(userId, { id: `${tag}-${i}`, uploadedAt: "2026-03-01T00:00:00Z", analysis: { extractedAt: "2026-03-01T00:00:01Z", source: "pdf", date: "2026-03-01", metrics: { steps: 1000 + i } } });
  store.measures.addObservations(userId, [{ key: `${tag}:${i}`, measureId: "steps", observedOn: "2026-03-01", value: i, provenance: { sourceKind: "synthetic", readAt: "2026-03-01T00:00:00Z" } }]);
  await store.updateUserAiSettings(userId, { [`k_${tag}_${i}`]: i });
}
store.close();
