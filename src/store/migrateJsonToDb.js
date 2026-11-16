// Imports the JSON app state into the measure store. Safe to run any number of times:
// every row has a deterministic id and is inserted with OR IGNORE. The original JSON
// is never modified; a copy is kept under backups/ the first time each distinct
// version of it is migrated.
import path from "node:path";
import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import { observationsFromIntegration, observationsFromReport } from "./reportObservations.js";

function isV2(state) {
  return Boolean(state && state.version === 2 && state.users && typeof state.users === "object" && state.userData && typeof state.userData === "object");
}

// Brings the database in line with a state object. With prune, report observations
// whose report no longer exists in the state are removed (used after a state replace).
export function reconcileState(measureStore, state, { prune = true } = {}) {
  const totals = { inserted: 0, skipped: 0, legacy: 0, pruned: 0 };
  const userIds = Object.keys(state.users);
  for (const userId of userIds) {
    const data = state.userData[userId] || { reports: [], integrations: {} };
    const observations = [];
    const legacy = [];
    for (const report of data.reports || []) {
      const r = observationsFromReport(report);
      observations.push(...r.observations);
      legacy.push(...r.legacy);
    }
    for (const [name, integration] of Object.entries(data.integrations || {})) {
      const r = observationsFromIntegration(name, integration);
      observations.push(...r.observations);
      legacy.push(...r.legacy);
    }
    const res = measureStore.addObservations(userId, observations, legacy);
    totals.inserted += res.inserted;
    totals.skipped += res.skipped;
    totals.legacy += res.legacyInserted;
    if (prune) {
      const live = new Set((data.reports || []).map((r) => r.id));
      for (const reportId of measureStore.reportIdsWithData(userId)) {
        if (!live.has(reportId)) totals.pruned += measureStore.deleteReportData(userId, reportId);
      }
    }
  }
  if (prune) {
    for (const userId of measureStore.userIds()) {
      if (!state.users[userId]) { measureStore.deleteUserData(userId); totals.pruned += 1; }
    }
  }
  return totals;
}

export async function migrateJsonToDb({ storageDir, measureStore, stateFileName = "app-state.json" }) {
  const statePath = path.join(storageDir, stateFileName);
  let raw;
  try {
    raw = await fs.readFile(statePath, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") return { status: "no-json" };
    throw err;
  }
  let state;
  try { state = JSON.parse(raw); } catch { return { status: "unreadable-json" }; }
  if (!isV2(state)) return { status: "not-v2" };

  const digest = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
  const backupDir = path.join(storageDir, "backups", "pre-sqlite");
  const backupPath = path.join(backupDir, `${stateFileName}.${digest}.json`);
  await fs.mkdir(backupDir, { recursive: true });
  try {
    await fs.copyFile(statePath, backupPath, fs.constants.COPYFILE_EXCL);
  } catch (err) {
    if (err?.code !== "EEXIST") throw err;
  }

  const totals = reconcileState(measureStore, state, { prune: false });
  measureStore.markMigration(`import_json_v1:${digest}`);
  return { status: "ok", backupPath, ...totals };
}
