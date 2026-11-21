// Health-records store (records.db; SQLite via node:sqlite): report metadata, integration
// data, and the measurement time series with one provenance record per value. It holds no
// credentials and no user identity: every row is keyed by an opaque subject id, which the
// identity store maps to a user. Writes run in BEGIN IMMEDIATE transactions with WAL and a
// busy timeout, so several processes may write the same file safely.
import path from "node:path";
import { mkdirSync } from "node:fs";
import crypto from "node:crypto";
import { openDatabase, runInTransaction } from "./sqlite.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS subjects (subject_id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reports (
  subject_id TEXT NOT NULL,
  id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  doc TEXT NOT NULL,
  PRIMARY KEY (subject_id, id)
);
CREATE TABLE IF NOT EXISTS integration_state (
  subject_id TEXT NOT NULL,
  name TEXT NOT NULL,
  doc TEXT NOT NULL,
  PRIMARY KEY (subject_id, name)
);
CREATE TABLE IF NOT EXISTS provenance (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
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
CREATE INDEX IF NOT EXISTS provenance_report ON provenance (subject_id, report_id);
CREATE TABLE IF NOT EXISTS observations (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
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
CREATE INDEX IF NOT EXISTS obs_series ON observations (subject_id, measure_id, observed_on);
CREATE TABLE IF NOT EXISTS legacy_records (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  report_id TEXT,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS legacy_user ON legacy_records (subject_id, report_id);
CREATE TABLE IF NOT EXISTS timeline_events (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('medication', 'supplement', 'event')),
  name TEXT NOT NULL,
  details TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_subject_date ON timeline_events (subject_id, start_date);
`;

export function hashId(...parts) {
  return crypto.createHash("sha256").update(parts.map(String).join("\u0001")).digest("hex").slice(0, 32);
}

// Column lists used for whole-file snapshots (sync, export, import).
const SNAPSHOT_TABLES = {
  subjects: ["subject_id", "created_at"],
  reports: ["subject_id", "id", "ord", "doc"],
  integration_state: ["subject_id", "name", "doc"],
  provenance: ["id", "subject_id", "source_kind", "report_id", "integration", "page", "region", "read_at", "extractor", "extractor_version", "confidence", "raw_label", "raw_value", "raw_unit"],
  observations: ["id", "subject_id", "measure_id", "catalogue_version", "observed_on", "value_num", "value_text", "unit", "range_low", "range_high", "range_text", "provenance_id"],
  legacy_records: ["id", "subject_id", "scope", "report_id", "key", "value_json"],
  timeline_events: ["id", "subject_id", "category", "name", "details", "start_date", "end_date", "created_at"]
};

export function createMeasureStore({ dbPath }) {
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = openDatabase(dbPath);
  db.exec(SCHEMA);

  const q = {
    insProv: db.prepare(`INSERT OR IGNORE INTO provenance
      (id,subject_id,source_kind,report_id,integration,page,region,read_at,extractor,extractor_version,confidence,raw_label,raw_value,raw_unit)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`),
    insObs: db.prepare(`INSERT OR IGNORE INTO observations
      (id,subject_id,measure_id,catalogue_version,observed_on,value_num,value_text,unit,range_low,range_high,range_text,provenance_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`),
    insLegacy: db.prepare(`INSERT OR IGNORE INTO legacy_records (id,subject_id,scope,report_id,key,value_json) VALUES (?,?,?,?,?,?)`)
  };

  const setMeta = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  const getMeta = db.prepare("SELECT value FROM meta WHERE key = ?");
  // Every write transaction stamps the file, so sync can tell which copy is newer.
  function tx(fn, { stamp = true } = {}) {
    return runInTransaction(db, () => {
      const out = fn();
      if (stamp) setMeta.run("last_updated_at", new Date().toISOString());
      return out;
    });
  }

  const nz = (v) => (v === undefined ? null : v);

  function writeObservation(subjectId, o) {
    const p = o.provenance || {};
    const id = o.id || (o.key ? hashId(subjectId, o.key) : crypto.randomUUID());
    if (!o.measureId || !/^\d{4}-\d{2}-\d{2}$/.test(o.observedOn || "")) throw new Error("measureId and observedOn (YYYY-MM-DD) are required");
    if (!p.sourceKind || !p.readAt) throw new Error("provenance.sourceKind and provenance.readAt are required");
    const hasNum = typeof o.value === "number" && Number.isFinite(o.value);
    const hasText = typeof o.valueText === "string" && o.valueText !== "";
    if (!hasNum && !hasText) throw new Error("an observation needs a finite value or valueText");
    q.insProv.run(id, subjectId, p.sourceKind, nz(p.reportId), nz(p.integration), nz(p.page),
      p.region == null ? null : JSON.stringify(p.region), p.readAt, nz(p.extractor), nz(p.extractorVersion),
      nz(p.confidence), nz(p.rawLabel), p.rawValue == null ? null : String(p.rawValue), nz(p.rawUnit));
    const r = q.insObs.run(id, subjectId, o.measureId, nz(o.catalogueVersion), o.observedOn, hasNum ? o.value : null,
      hasText ? o.valueText : null, nz(o.unit), nz(o.range?.low), nz(o.range?.high), nz(o.range?.text), id);
    return r.changes > 0;
  }

  function addObservations(subjectId, list, legacy = []) {
    return tx(() => {
      let inserted = 0;
      for (const o of list) if (writeObservation(subjectId, o)) inserted += 1;
      let legacyInserted = 0;
      for (const l of legacy) {
        const id = hashId(subjectId, l.scope, l.reportId ?? "", l.key);
        if (q.insLegacy.run(id, subjectId, l.scope, nz(l.reportId), l.key, JSON.stringify(l.value)).changes > 0) legacyInserted += 1;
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
    getSeries(subjectId, measureId, { from = "0000-01-01", to = "9999-12-31" } = {}) {
      return db.prepare(`${SELECT} WHERE o.subject_id = ? AND o.measure_id = ? AND o.observed_on BETWEEN ? AND ?
        ORDER BY o.observed_on, p.read_at, o.id`).all(subjectId, measureId, from, to).map(rowToPoint);
    },
    listMeasures(subjectId) {
      return db.prepare(`SELECT measure_id, COUNT(*) n, MIN(observed_on) first_on, MAX(observed_on) last_on
        FROM observations WHERE subject_id = ? GROUP BY measure_id ORDER BY measure_id`).all(subjectId)
        .map((r) => ({ measureId: r.measure_id, count: r.n, firstOn: r.first_on, lastOn: r.last_on }));
    },
    // Distinct recent days per measure, newest first: used for "what changed".
    getRecent(subjectId, measureId, limit = 2) {
      return db.prepare(`${SELECT} WHERE o.subject_id = ? AND o.measure_id = ? ORDER BY o.observed_on DESC, p.read_at DESC, o.id LIMIT ?`)
        .all(subjectId, measureId, limit).map(rowToPoint);
    },
    getLegacyRecords(subjectId) {
      return db.prepare("SELECT scope, report_id, key, value_json FROM legacy_records WHERE subject_id = ? ORDER BY scope, report_id, key")
        .all(subjectId).map((r) => ({ scope: r.scope, reportId: r.report_id, key: r.key, value: JSON.parse(r.value_json) }));
    },
    countObservations(subjectId) {
      const sql = subjectId ? "SELECT COUNT(*) n FROM observations WHERE subject_id = ?" : "SELECT COUNT(*) n FROM observations";
      return (subjectId ? db.prepare(sql).get(subjectId) : db.prepare(sql).get()).n;
    },
    reportIdsWithData(subjectId) {
      return db.prepare("SELECT DISTINCT report_id FROM provenance WHERE subject_id = ? AND source_kind = 'report' AND report_id IS NOT NULL")
        .all(subjectId).map((r) => r.report_id);
    },
    deleteReportData(subjectId, reportId) {
      return tx(() => {
        const a = db.prepare("DELETE FROM provenance WHERE subject_id = ? AND report_id = ?").run(subjectId, reportId).changes;
        db.prepare("DELETE FROM legacy_records WHERE subject_id = ? AND report_id = ?").run(subjectId, reportId);
        return a;
      });
    },
    deleteUserData(subjectId) {
      tx(() => {
        db.prepare("DELETE FROM provenance WHERE subject_id = ?").run(subjectId);
        db.prepare("DELETE FROM legacy_records WHERE subject_id = ?").run(subjectId);
        db.prepare("DELETE FROM timeline_events WHERE subject_id = ?").run(subjectId);
      });
    },
    addTimelineEvent(subjectId, event) {
      return tx(() => {
        const id = event.id || crypto.randomUUID();
        const createdAt = event.createdAt || new Date().toISOString();
        db.prepare(`INSERT INTO timeline_events (id, subject_id, category, name, details, start_date, end_date, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
          id, subjectId, event.category, event.name, event.details || null, event.startDate, event.endDate || null, createdAt
        );
        return { id, subjectId, ...event, createdAt };
      });
    },
    listTimelineEvents(subjectId) {
      return db.prepare(`SELECT * FROM timeline_events WHERE subject_id = ? ORDER BY start_date ASC, created_at ASC`).all(subjectId).map((r) => ({
        id: r.id,
        subjectId: r.subject_id,
        category: r.category,
        name: r.name,
        details: r.details,
        startDate: r.start_date,
        endDate: r.end_date,
        createdAt: r.created_at
      }));
    },
    deleteTimelineEvent(subjectId, eventId) {
      return tx(() => {
        const info = db.prepare(`DELETE FROM timeline_events WHERE subject_id = ? AND id = ?`).run(subjectId, eventId);
        return info.changes > 0;
      });
    },
    getTimelineEventsForRange(subjectId, minDate, maxDate) {
      return db.prepare(`SELECT * FROM timeline_events WHERE subject_id = ? AND start_date <= ? AND (end_date IS NULL OR end_date >= ?) ORDER BY start_date ASC`).all(subjectId, maxDate, minDate).map((r) => ({
        id: r.id,
        subjectId: r.subject_id,
        category: r.category,
        name: r.name,
        details: r.details,
        startDate: r.start_date,
        endDate: r.end_date,
        createdAt: r.created_at
      }));
    },
    userIds() { return this.subjectIds(); },
    markMigration(name, at = new Date().toISOString()) {
      return db.prepare("INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(name, at).changes > 0;
    },
    // ---- subjects, reports and integration data (all keyed by opaque subject id)
    ensureSubject(subjectId) {
      db.prepare("INSERT OR IGNORE INTO subjects (subject_id, created_at) VALUES (?, ?)").run(subjectId, new Date().toISOString());
    },
    subjectIds() {
      return db.prepare(`SELECT subject_id FROM subjects UNION SELECT subject_id FROM reports UNION SELECT subject_id FROM provenance
        UNION SELECT subject_id FROM integration_state UNION SELECT subject_id FROM legacy_records`).all().map((r) => r.subject_id);
    },
    subjectSummary() {
      const count = (table, col = "subject_id") => Object.fromEntries(db.prepare(`SELECT ${col} k, COUNT(*) n FROM ${table} GROUP BY ${col}`).all().map((r) => [r.k, r.n]));
      const reports = count("reports");
      const observations = count("observations");
      return this.subjectIds().sort().map((subjectId) => ({ subjectId, reports: reports[subjectId] || 0, observations: observations[subjectId] || 0 }));
    },
    addReport(subjectId, report) {
      tx(() => {
        db.prepare("INSERT OR IGNORE INTO subjects (subject_id, created_at) VALUES (?, ?)").run(subjectId, new Date().toISOString());
        const next = db.prepare("SELECT COALESCE(MAX(ord), 0) + 1 n FROM reports WHERE subject_id = ?").get(subjectId).n;
        db.prepare("INSERT OR IGNORE INTO reports (subject_id, id, ord, doc) VALUES (?, ?, ?, ?)").run(subjectId, report.id, next, JSON.stringify(report));
      });
      return report;
    },
    listReports(subjectId) {
      return db.prepare("SELECT doc FROM reports WHERE subject_id = ? ORDER BY ord DESC").all(subjectId).map((r) => JSON.parse(r.doc));
    },
    getReport(subjectId, reportId) {
      const row = db.prepare("SELECT doc FROM reports WHERE subject_id = ? AND id = ?").get(subjectId, reportId);
      return row ? JSON.parse(row.doc) : null;
    },
    updateReport(subjectId, reportId, updates) {
      return tx(() => {
        const row = db.prepare("SELECT doc FROM reports WHERE subject_id = ? AND id = ?").get(subjectId, reportId);
        if (!row) return null;
        const doc = Object.assign(JSON.parse(row.doc), updates);
        db.prepare("UPDATE reports SET doc = ? WHERE subject_id = ? AND id = ?").run(JSON.stringify(doc), subjectId, reportId);
        return doc;
      });
    },
    // Removes the report and every value read from it.
    removeReport(subjectId, reportId) {
      return tx(() => {
        const removed = db.prepare("DELETE FROM reports WHERE subject_id = ? AND id = ?").run(subjectId, reportId).changes > 0;
        db.prepare("DELETE FROM provenance WHERE subject_id = ? AND report_id = ?").run(subjectId, reportId);
        db.prepare("DELETE FROM legacy_records WHERE subject_id = ? AND report_id = ?").run(subjectId, reportId);
        return removed;
      });
    },
    getIntegrationState(subjectId, name) {
      const row = db.prepare("SELECT doc FROM integration_state WHERE subject_id = ? AND name = ?").get(subjectId, name);
      return row ? JSON.parse(row.doc) : null;
    },
    setIntegrationState(subjectId, name, doc, { ifAbsent = false } = {}) {
      tx(() => {
        db.prepare("INSERT OR IGNORE INTO subjects (subject_id, created_at) VALUES (?, ?)").run(subjectId, new Date().toISOString());
        db.prepare(`INSERT INTO integration_state (subject_id, name, doc) VALUES (?, ?, ?)
          ON CONFLICT(subject_id, name) DO ${ifAbsent ? "NOTHING" : "UPDATE SET doc = excluded.doc"}`).run(subjectId, name, JSON.stringify(doc));
      });
    },
    // Deletes everything held for a subject.
    deleteSubject(subjectId) {
      tx(() => {
        for (const t of ["provenance", "legacy_records", "reports", "integration_state", "subjects"]) {
          db.prepare(`DELETE FROM ${t} WHERE subject_id = ?`).run(subjectId);
        }
      });
    },
    // ---- whole-file snapshots for sync, export and import
    lastUpdatedAt() { return getMeta.get("last_updated_at")?.value || null; },
    getMeta(key) { return getMeta.get(key)?.value ?? null; },
    exportSnapshot() {
      const tables = {};
      for (const [t, cols] of Object.entries(SNAPSHOT_TABLES)) {
        tables[t] = db.prepare(`SELECT ${cols.join(", ")} FROM ${t} ORDER BY ${cols[0]}, ${cols[1]}`).all().map((r) => ({ ...r }));
      }
      return { format: "cheerbud-records", version: 1, metadata: { lastUpdatedAt: this.lastUpdatedAt() || new Date(0).toISOString() }, tables };
    },
    importSnapshot(snapshot) {
      if (snapshot?.format !== "cheerbud-records" || snapshot.version !== 1 || typeof snapshot.tables !== "object") throw new Error("Not a CheerBud records snapshot");
      tx(() => {
        for (const t of Object.keys(SNAPSHOT_TABLES).reverse()) db.prepare(`DELETE FROM ${t}`).run();
        for (const [t, cols] of Object.entries(SNAPSHOT_TABLES)) {
          const stmt = db.prepare(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
          for (const row of snapshot.tables[t] || []) stmt.run(...cols.map((c) => (row[c] === undefined ? null : row[c])));
        }
        setMeta.run("last_updated_at", snapshot.metadata?.lastUpdatedAt || new Date().toISOString());
      }, { stamp: false });
    },
    close() { db.close(); }
  };
}

export const createRecordsStore = createMeasureStore;
