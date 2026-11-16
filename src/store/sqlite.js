import { createRequire } from "node:module";

export const MIN_NODE = "22.13";

// Loads node:sqlite synchronously, with a message a person can act on if the runtime lacks it.
export function loadSqlite(load = () => createRequire(import.meta.url)("node:sqlite")) {
  try {
    return load();
  } catch (error) {
    throw new Error(
      `CheerBud needs a runtime that provides node:sqlite (Node.js ${MIN_NODE} or newer). ` +
        `This one is ${process.version} and cannot load it (${error.message}). ` +
        "Install a newer Node.js, or use a CheerBud build whose Electron includes it, then start again."
    );
  }
}

export function openDatabase(dbPath) {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA busy_timeout = 15000");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  return db;
}

// Runs fn inside one write transaction. fn must be synchronous.
export function runInTransaction(db, fn) {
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
