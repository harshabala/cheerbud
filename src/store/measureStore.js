// Local time-series store (SQLite via node:sqlite, bundled with Node).
// One observation per value, each with its own provenance record. Every query is
// scoped by user id. Writes run in BEGIN IMMEDIATE transactions with WAL and a busy
// timeout, so several processes may write the same file safely.
import path from "node:path";
import { mkdirSync } from "node:fs";
import crypto from "node:crypto";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS provenance (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('report','integration','manual','synthetic')),
  report_id TEXT,
  integration TEXT,
  page INTEGER,
  region TEXT,
  read_at TEXT NOT NULL,
  extractor TEXT,
  extractor_version TEXT,
  confidence REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  raw_label TEXT,
  raw_value TEXT,
  raw_unit TEXT
);
CREATE INDEX IF NOT EXISTS provenance_report ON provenance (user_id, report_id);
CREATE TABLE IF NOT EXISTS observations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  measure_id TEXT NOT NULL,
  catalogue_version TEXT,
  observed_on TEXT NOT NULL,
  value_num REAL,
  value_text TEXT,
  unit TEXT,
  range_low REAL,
  range_high REAL,
  range_text TEXT,
  provenance_id TEXT NOT NULL REFERENCES provenance(id) ON DELETE CASCADE,
  CHECK (value_num IS NOT NULL OR value_text IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS obs_series ON observations (user_id, measure_id, observed_on);
CREATE TABLE IF NOT EXISTS legacy_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  report_id TEXT,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS legacy_user ON legacy_records (user_id, report_id);
`;

export function hashId(...parts) {
  return crypto.createHash("sha256").update(parts.map(String).join("\u0001")).digest("hex").slice(0, 32);
}

export async function createMeasureStore({ dbPath }) {
  const { DatabaseSync } = await import("node:sqlite");
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA busy_timeout = 15000");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA);

  const q = {
    insProv: db.prepare(`INSERT OR IGNORE INTO provenance
      (id,user_id,source_kind,report_id,integration,page,region,read_at,extractor,extractor_version,confidence,raw_label,raw_value,raw_unit)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`),
    insObs: db.prepare(`INSERT OR IGNORE INTO observations
      (id,user_id,measure_id,catalogue_version,observed_on,value_num,value_text,unit,range_low,range_high,range_text,provenance_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`),
    insLegacy: db.prepare(`INSERT OR IGNORE INTO legacy_records (id,user_id,scope,report_id,key,value_json) VALUES (?,?,?,?,?,?)`)
  };

  // Runs fn inside one write transaction. fn must be synchronous.
  function tx(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch { /* already rolled back */ }
      throw err;
    }
  }

  const nz = (v) => (v === undefined ? null : v);

  function writeObservation(userId, o) {
    const p = o.provenance || {};
    const id = o.id || (o.key ? hashId(userId, o.key) : crypto.randomUUID());
    if (!o.measureId || !/^\d{4}-\d{2}-\d{2}$/.test(o.observedOn || "")) throw new Error("measureId and observedOn (YYYY-MM-DD) are required");
    if (!p.sourceKind || !p.readAt) throw new Error("provenance.sourceKind and provenance.readAt are required");
    const hasNum = typeof o.value === "number" && Number.isFinite(o.value);
    const hasText = typeof o.valueText === "string" && o.valueText !== "";
    if (!hasNum && !hasText) throw new Error("an observation needs a finite value or valueText");
    q.insProv.run(id, userId, p.sourceKind, nz(p.reportId), nz(p.integration), nz(p.page),
      p.region == null ? null : JSON.stringify(p.region), p.readAt, nz(p.extractor), nz(p.extractorVersion),
      nz(p.confidence), nz(p.rawLabel), p.rawValue == null ? null : String(p.rawValue), nz(p.rawUnit));
    const r = q.insObs.run(id, userId, o.measureId, nz(o.catalogueVersion), o.observedOn, hasNum ? o.value : null,
      hasText ? o.valueText : null, nz(o.unit), nz(o.range?.low), nz(o.range?.high), nz(o.range?.text), id);
    return r.changes > 0;
  }

  function addObservations(userId, list, legacy = []) {
    return tx(() => {
      let inserted = 0;
      for (const o of list) if (writeObservation(userId, o)) inserted += 1;
      let legacyInserted = 0;
      for (const l of legacy) {
        const id = hashId(userId, l.scope, l.reportId ?? "", l.key);
        if (q.insLegacy.run(id, userId, l.scope, nz(l.reportId), l.key, JSON.stringify(l.value)).changes > 0) legacyInserted += 1;
      }
      return { inserted, skipped: list.length - inserted, legacyInserted };
    });
  }

  const rowToPoint = (r) => ({
    id: r.id, measureId: r.measure_id, observedOn: r.observed_on, value: r.value_num, valueText: r.value_text,
    unit: r.unit, range: r.range_low == null && r.range_high == null && r.range_text == null ? null : { low: r.range_low, high: r.range_high, text: r.range_text },
    provenance: {
      sourceKind: r.source_kind, reportId: r.report_id, integration: r.integration, page: r.page,
      region: r.region ? JSON.parse(r.region) : null, readAt: r.read_at, extractor: r.extractor,
      extractorVersion: r.extractor_version, confidence: r.confidence, rawLabel: r.raw_label, rawValue: r.raw_value, rawUnit: r.raw_unit
    }
  });

  const SELECT = `SELECT o.*, p.source_kind, p.report_id, p.integration, p.page, p.region, p.read_at, p.extractor,
    p.extractor_version, p.confidence, p.raw_label, p.raw_value, p.raw_unit
    FROM observations o JOIN provenance p ON p.id = o.provenance_id`;

  return {
    dbPath,
    addObservations,
    tx,
    getSeries(userId, measureId, { from = "0000-01-01", to = "9999-12-31" } = {}) {
      return db.prepare(`${SELECT} WHERE o.user_id = ? AND o.measure_id = ? AND o.observed_on BETWEEN ? AND ?
        ORDER BY o.observed_on, p.read_at, o.id`).all(userId, measureId, from, to).map(rowToPoint);
    },
    listMeasures(userId) {
      return db.prepare(`SELECT measure_id, COUNT(*) n, MIN(observed_on) first_on, MAX(observed_on) last_on
        FROM observations WHERE user_id = ? GROUP BY measure_id ORDER BY measure_id`).all(userId)
        .map((r) => ({ measureId: r.measure_id, count: r.n, firstOn: r.first_on, lastOn: r.last_on }));
    },
    // Distinct recent days per measure, newest first: used for "what changed".
    getRecent(userId, measureId, limit = 2) {
      return db.prepare(`${SELECT} WHERE o.user_id = ? AND o.measure_id = ? ORDER BY o.observed_on DESC, p.read_at DESC, o.id LIMIT ?`)
        .all(userId, measureId, limit).map(rowToPoint);
    },
    getLegacyRecords(userId) {
      return db.prepare("SELECT scope, report_id, key, value_json FROM legacy_records WHERE user_id = ? ORDER BY scope, report_id, key")
        .all(userId).map((r) => ({ scope: r.scope, reportId: r.report_id, key: r.key, value: JSON.parse(r.value_json) }));
    },
    countObservations(userId) {
      const sql = userId ? "SELECT COUNT(*) n FROM observations WHERE user_id = ?" : "SELECT COUNT(*) n FROM observations";
      return (userId ? db.prepare(sql).get(userId) : db.prepare(sql).get()).n;
    },
    reportIdsWithData(userId) {
      return db.prepare("SELECT DISTINCT report_id FROM provenance WHERE user_id = ? AND source_kind = 'report' AND report_id IS NOT NULL")
        .all(userId).map((r) => r.report_id);
    },
    deleteReportData(userId, reportId) {
      return tx(() => {
        const a = db.prepare("DELETE FROM provenance WHERE user_id = ? AND report_id = ?").run(userId, reportId).changes;
        db.prepare("DELETE FROM legacy_records WHERE user_id = ? AND report_id = ?").run(userId, reportId);
        return a;
      });
    },
    deleteUserData(userId) {
      tx(() => {
        db.prepare("DELETE FROM provenance WHERE user_id = ?").run(userId);
        db.prepare("DELETE FROM legacy_records WHERE user_id = ?").run(userId);
      });
    },
    userIds() {
      return db.prepare("SELECT DISTINCT user_id FROM provenance").all().map((r) => r.user_id);
    },
    markMigration(name, at = new Date().toISOString()) {
      return db.prepare("INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(name, at).changes > 0;
    },
    close() { db.close(); }
  };
}
