// One-time move from the old layout (app-state.json plus the first cheerbud.db) to the split
// layout (identity.db and records.db). The old files are never modified or deleted; each is
// copied to backups/pre-split/ first (exclusive create, content hash checked). Every insert is
// keyed and ignores duplicates, so a run that was cut short is finished by the next one, and a
// completed run is a no-op. The marker is written last.
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { promises as fs, constants as fsc, existsSync } from "node:fs";
import { observationsFromIntegration, observationsFromReport } from "./reportObservations.js";
import { hashId } from "./measureStore.js";
import { isV2State } from "../setupState.js";

const MARKER = "legacy_migration";
const INTEGRATIONS = ["googleFit", "appleHealth"];

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

async function backupFile(src, backupDir) {
  const buf = await fs.readFile(src);
  const digest = sha(buf);
  const dest = path.join(backupDir, `${path.basename(src)}.${digest.slice(0, 16)}`);
  await fs.mkdir(backupDir, { recursive: true });
  try {
    await fs.copyFile(src, dest, fsc.COPYFILE_EXCL);
  } catch (err) {
    if (err?.code !== "EEXIST") throw err;
  }
  if (sha(await fs.readFile(dest)) !== digest) throw new Error(`Backup of ${path.basename(src)} does not match the original`);
  return { path: dest, sha256: digest };
}

function readOldMeasures(dbPath) {
  if (!existsSync(dbPath)) return null;
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
  const old = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const all = (t) => old.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r }));
    return { provenance: all("provenance"), observations: all("observations"), legacy: all("legacy_records") };
  } finally {
    old.close();
  }
}

export async function migrateLegacyStorage({ storageDir, store, stateFileName = "app-state.json", oldDbName = "cheerbud.db" }) {
  const { identity, records } = store;
  if (identity.getMeta(MARKER)) return { status: "already-migrated" };
  if (identity.countUsers() > 0) return { status: "identity-not-empty" };

  const statePath = path.join(storageDir, stateFileName);
  const oldDbPath = path.join(storageDir, oldDbName);

  let raw = null;
  try {
    raw = await fs.readFile(statePath, "utf8");
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }
  if (raw === null) return { status: "nothing-to-migrate" };
  let state;
  try { state = JSON.parse(raw); } catch { return { status: "unreadable-json" }; }
  if (!isV2State(state)) return { status: "not-v2" };
  if (!Object.keys(state.users).length) return { status: "nothing-to-migrate" };

  const backupDir = path.join(storageDir, "backups", "pre-split");
  const backups = { state: await backupFile(statePath, backupDir) };
  if (existsSync(oldDbPath)) backups.measures = await backupFile(oldDbPath, backupDir);

  const oldMeasures = readOldMeasures(oldDbPath);
  const totals = { users: 0, reports: 0, observations: 0, copiedObservations: 0, legacyRecords: 0 };

  for (const [userId, u] of Object.entries(state.users)) {
    // Users and their subject mapping. A re-run keeps the subject made the first time.
    const subjectId = identity.getSubjectId(userId) || crypto.randomUUID();
    records.ensureSubject(subjectId);
    const inserted = identity.insertUser({
      id: userId, name: u.name, pinHash: u.pinHash, isAdmin: Boolean(u.isAdmin), createdAt: u.createdAt || new Date().toISOString(),
      failedAttempts: u.failedAttempts || 0, lockedUntil: u.lockedUntil ?? null, aiSettings: u.aiSettings || { enabled: false }
    }, subjectId, { maxUsers: 1000, ignoreExisting: true });
    if (inserted.created) totals.users += 1;
    const sid = inserted.subjectId;

    const data = state.userData?.[userId] || { reports: [], integrations: {} };
    const reports = data.reports || [];
    // The JSON lists newest first; ord counts up, so assign from the oldest.
    const have = new Set(records.listReports(sid).map((r) => r.id));
    for (const report of [...reports].reverse()) {
      if (!have.has(report.id)) { records.addReport(sid, report); totals.reports += 1; }
    }
    for (const name of INTEGRATIONS) {
      const { settings, ...rest } = data.integrations?.[name] || {};
      records.setIntegrationState(sid, name, { connected: false, lastSync: null, data: {}, ...rest }, { ifAbsent: true });
      identity.setIntegrationSettings(userId, name, settings || {}, { ifAbsent: true });
    }

    // Values: regenerate from the JSON, then carry over old-database rows that cannot be regenerated.
    const regenerated = [];
    const regeneratedLegacy = [];
    for (const report of reports) {
      const r = observationsFromReport(report);
      regenerated.push(...r.observations);
      regeneratedLegacy.push(...r.legacy);
    }
    for (const [name, integration] of Object.entries(data.integrations || {})) {
      const r = observationsFromIntegration(name, integration);
      regenerated.push(...r.observations);
      regeneratedLegacy.push(...r.legacy);
    }
    const res = records.addObservations(sid, regenerated, regeneratedLegacy);
    totals.observations += res.inserted;
    totals.legacyRecords += res.legacyInserted;

    if (oldMeasures) {
      const derivedObs = new Set(regenerated.map((o) => hashId(userId, o.key)));
      const derivedLegacy = new Set(regeneratedLegacy.map((l) => hashId(userId, l.scope, l.reportId ?? "", l.key)));
      const provById = new Map(oldMeasures.provenance.filter((p) => p.user_id === userId).map((p) => [p.id, p]));
      const carry = oldMeasures.observations
        .filter((o) => o.user_id === userId && !derivedObs.has(o.id) && provById.has(o.provenance_id))
        .map((o) => {
          const p = provById.get(o.provenance_id);
          return {
            // Scoped to the subject so ids never collide across subjects.
            id: hashId(sid, "carried", o.id), measureId: o.measure_id, catalogueVersion: o.catalogue_version, observedOn: o.observed_on,
            value: o.value_num ?? undefined, valueText: o.value_text ?? undefined, unit: o.unit,
            range: o.range_low == null && o.range_high == null && o.range_text == null ? undefined : { low: o.range_low, high: o.range_high, text: o.range_text },
            provenance: {
              sourceKind: p.source_kind, reportId: p.report_id, integration: p.integration, page: p.page,
              region: p.region ? JSON.parse(p.region) : null, readAt: p.read_at, extractor: p.extractor,
              extractorVersion: p.extractor_version, confidence: p.confidence, rawLabel: p.raw_label, rawValue: p.raw_value, rawUnit: p.raw_unit
            }
          };
        });
      const carryLegacy = oldMeasures.legacy.filter((l) => l.user_id === userId && !derivedLegacy.has(l.id))
        .map((l) => ({ scope: l.scope, reportId: l.report_id, key: l.key, value: JSON.parse(l.value_json) }));
      const c = records.addObservations(sid, carry, carryLegacy);
      totals.copiedObservations += c.inserted;
      totals.legacyRecords += c.legacyInserted;
    }
  }

  if (state.metadata?.migratedFromV1) identity.setMeta("migrated_from_v1", "1");
  identity.setMeta(MARKER, JSON.stringify({ at: new Date().toISOString(), stateSha256: backups.state.sha256, measuresSha256: backups.measures?.sha256 ?? null }));
  return { status: "ok", backups, ...totals };
}
