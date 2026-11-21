// Identity store (identity.db): users, PIN hashes, lockout counters, AI settings, integration
// settings (tokens, keys) and the user to subject mapping. It holds no health values.
// The only thing it shares with the records store is the opaque subject id in user_map.
import path from "node:path";
import { mkdirSync } from "node:fs";
import { openDatabase, runInTransaction } from "./sqlite.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  ai_settings TEXT NOT NULL DEFAULT '{"enabled":false}'
);
CREATE TABLE IF NOT EXISTS integration_settings (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  settings TEXT NOT NULL,
  PRIMARY KEY (user_id, name)
);
CREATE TABLE IF NOT EXISTS user_map (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  relationship TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS profile_map (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL UNIQUE
);
`;

const rowToUser = (r) => r && ({
  id: r.id, name: r.name, pinHash: r.pin_hash, isAdmin: Boolean(r.is_admin), createdAt: r.created_at,
  failedAttempts: r.failed_attempts, lockedUntil: r.locked_until, aiSettings: JSON.parse(r.ai_settings)
});

const rowToProfile = (r) => r && ({
  id: r.id, ownerId: r.owner_id, name: r.name, relationship: r.relationship, createdAt: r.created_at
});

const SNAPSHOT_TABLES = {
  users: ["id", "name", "pin_hash", "is_admin", "created_at", "failed_attempts", "locked_until", "ai_settings"],
  integration_settings: ["user_id", "name", "settings"],
  user_map: ["user_id", "subject_id"],
  profiles: ["id", "owner_id", "name", "relationship", "created_at"],
  profile_map: ["profile_id", "subject_id"]
};

export function createIdentityStore({ dbPath }) {
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = openDatabase(dbPath);
  db.exec(SCHEMA);

  const setMeta = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  const getMeta = db.prepare("SELECT value FROM meta WHERE key = ?");
  function tx(fn, { stamp = true } = {}) {
    return runInTransaction(db, () => {
      const out = fn();
      if (stamp) setMeta.run("last_updated_at", new Date().toISOString());
      return out;
    });
  }
  if (!getMeta.get("created_at")) tx(() => {
    setMeta.run("created_at", new Date().toISOString());
    setMeta.run("device_id", globalThis.crypto.randomUUID());
  }, { stamp: false });

  return {
    tx,
    getMeta: (key) => getMeta.get(key)?.value ?? null,
    setMeta: (key, value) => tx(() => setMeta.run(key, String(value)), { stamp: false }),
    lastUpdatedAt: () => getMeta.get("last_updated_at")?.value || getMeta.get("created_at").value,
    countUsers: () => db.prepare("SELECT COUNT(*) n FROM users").get().n,
    listUsers: () => db.prepare("SELECT * FROM users ORDER BY created_at, id").all().map(rowToUser),
    getUser: (id) => rowToUser(db.prepare("SELECT * FROM users WHERE id = ?").get(id)),
    // Creates the user and its subject mapping together; the caller makes the subject in records first.
    insertUser(user, subjectId, { maxUsers = 6, ignoreExisting = false } = {}) {
      return tx(() => {
        const existing = db.prepare("SELECT subject_id FROM user_map WHERE user_id = ?").get(user.id);
        if (existing && ignoreExisting) return { created: false, subjectId: existing.subject_id };
        if (db.prepare("SELECT COUNT(*) n FROM users").get().n >= maxUsers) {
          const err = new Error("Maximum of 6 users");
          err.status = 400;
          throw err;
        }
        db.prepare(`INSERT INTO users (id, name, pin_hash, is_admin, created_at, failed_attempts, locked_until, ai_settings)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(user.id, user.name, user.pinHash, user.isAdmin ? 1 : 0, user.createdAt,
          user.failedAttempts || 0, user.lockedUntil ?? null, JSON.stringify(user.aiSettings || { enabled: false }));
        db.prepare("INSERT INTO user_map (user_id, subject_id) VALUES (?, ?)").run(user.id, subjectId);
        return { created: true, subjectId };
      });
    },
    updateUser(id, fields) {
      return tx(() => {
        const cols = { name: "name", pinHash: "pin_hash", failedAttempts: "failed_attempts", lockedUntil: "locked_until" };
        for (const [k, col] of Object.entries(cols)) {
          if (fields[k] !== undefined) db.prepare(`UPDATE users SET ${col} = ? WHERE id = ?`).run(fields[k], id);
        }
        return rowToUser(db.prepare("SELECT * FROM users WHERE id = ?").get(id));
      });
    },
    setAiSettings(id, settings) {
      tx(() => db.prepare("UPDATE users SET ai_settings = ? WHERE id = ?").run(JSON.stringify(settings), id));
    },
    // Returns the subject id that was mapped, so the caller can delete that subject's records.
    deleteUser(id) {
      return tx(() => {
        const row = db.prepare("SELECT subject_id FROM user_map WHERE user_id = ?").get(id);
        db.prepare("DELETE FROM users WHERE id = ?").run(id);
        return row?.subject_id ?? null;
      });
    },
    listProfiles: (ownerId) => db.prepare("SELECT * FROM profiles WHERE owner_id = ? ORDER BY created_at, id").all(ownerId).map(rowToProfile),
    getProfile: (id) => rowToProfile(db.prepare("SELECT * FROM profiles WHERE id = ?").get(id)),
    insertProfile(profile, subjectId) {
      return tx(() => {
        db.prepare("INSERT INTO profiles (id, owner_id, name, relationship, created_at) VALUES (?, ?, ?, ?, ?)").run(
          profile.id, profile.ownerId, profile.name, profile.relationship || "", profile.createdAt
        );
        db.prepare("INSERT INTO profile_map (profile_id, subject_id) VALUES (?, ?)").run(profile.id, subjectId);
        return { id: profile.id, subjectId };
      });
    },
    deleteProfile(id) {
      return tx(() => {
        const row = db.prepare("SELECT subject_id FROM profile_map WHERE profile_id = ?").get(id);
        db.prepare("DELETE FROM profiles WHERE id = ?").run(id);
        return row?.subject_id ?? null;
      });
    },
    getSubjectId: (id) => {
      const user = db.prepare("SELECT subject_id FROM user_map WHERE user_id = ?").get(id);
      if (user) return user.subject_id;
      const profile = db.prepare("SELECT subject_id FROM profile_map WHERE profile_id = ?").get(id);
      return profile?.subject_id ?? null;
    },
    mappedSubjectIds: () => {
      const users = db.prepare("SELECT subject_id FROM user_map").all().map((r) => r.subject_id);
      const profiles = db.prepare("SELECT subject_id FROM profile_map").all().map((r) => r.subject_id);
      return [...users, ...profiles];
    },
    getIntegrationSettings: (userId, name) => {
      const row = db.prepare("SELECT settings FROM integration_settings WHERE user_id = ? AND name = ?").get(userId, name);
      return row ? JSON.parse(row.settings) : null;
    },
    setIntegrationSettings(userId, name, settings, { ifAbsent = false } = {}) {
      tx(() => db.prepare(`INSERT INTO integration_settings (user_id, name, settings) VALUES (?, ?, ?)
        ON CONFLICT(user_id, name) DO ${ifAbsent ? "NOTHING" : "UPDATE SET settings = excluded.settings"}`).run(userId, name, JSON.stringify(settings)));
    },
    exportSnapshot() {
      const tables = {};
      for (const [t, cols] of Object.entries(SNAPSHOT_TABLES)) {
        tables[t] = db.prepare(`SELECT ${cols.join(", ")} FROM ${t} ORDER BY ${cols[0]}`).all().map((r) => ({ ...r }));
      }
      return {
        format: "cheerbud-identity", version: 1,
        metadata: { lastUpdatedAt: this.lastUpdatedAt(), createdAt: getMeta.get("created_at").value, deviceId: getMeta.get("device_id").value, migratedFromV1: getMeta.get("migrated_from_v1") ? true : false },
        tables
      };
    },
    importSnapshot(snapshot) {
      if (snapshot?.format !== "cheerbud-identity" || snapshot.version !== 1 || typeof snapshot.tables !== "object") throw new Error("Not a CheerBud identity snapshot");
      const missing = (snapshot.tables.users || []).some((u) => typeof u.pin_hash !== "string" || !u.pin_hash);
      if (missing) throw new Error("Imported users must include pin hashes");
      tx(() => {
        for (const t of Object.keys(SNAPSHOT_TABLES).reverse()) db.prepare(`DELETE FROM ${t}`).run();
        for (const [t, cols] of Object.entries(SNAPSHOT_TABLES)) {
          const stmt = db.prepare(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
          for (const row of snapshot.tables[t] || []) stmt.run(...cols.map((c) => (row[c] === undefined ? null : row[c])));
        }
        setMeta.run("last_updated_at", snapshot.metadata?.lastUpdatedAt || new Date().toISOString());
        if (snapshot.metadata?.migratedFromV1) setMeta.run("migrated_from_v1", "1");
      }, { stamp: false });
    },
    close() { db.close(); }
  };
}
