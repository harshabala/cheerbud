import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { createIdentityStore } from "./identityStore.js";
import { createMeasureStore } from "./measureStore.js";
import { observationsFromReport } from "./reportObservations.js";
import { httpError } from "../httpError.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_BASE_MS = 30_000;
const LOCKOUT_MAX_MS = 15 * 60_000;

function getDefaultStorageDir() {
  if (process.env.CHEERBUD_STORAGE_DIR) {
    return path.resolve(process.env.CHEERBUD_STORAGE_DIR);
  }
  const isAsar = __dirname.includes(".asar");
  if (isAsar) {
    return path.join(os.homedir(), "Library", "Application Support", "CheerBud Health", "storage");
  }
  return path.resolve(__dirname, "../../storage");
}

const INTEGRATION_NAMES = ["googleFit", "appleHealth"];
const emptyIntegration = () => ({ connected: false, lastSync: null, data: {}, settings: {} });

// The application store: an identity store (identity.db) and a records store (records.db)
// behind one user-id based API. Callers use user ids; this layer maps them to the opaque
// subject ids the records file uses, so the records file never sees a user id.
function createDataStore({
  storageDir = getDefaultStorageDir(),
  uploadsDir = path.join(storageDir, "uploads")
} = {}) {
  const identity = createIdentityStore({ dbPath: path.join(storageDir, "identity.db") });
  const records = createMeasureStore({ dbPath: path.join(storageDir, "records.db") });

  // Users leave the store without their PIN hash or AI settings (which hold the
  // user's own API key and last insight); read those through getUserAiSettings.
  const stripPin = ({ pinHash: _pin, aiSettings: _ai, ...pub }) => pub;
  const notFound = () => httpError(404, "User not found");
  const subjectOf = (userId) => identity.getSubjectId(userId);

  function composeIntegration(userId, subjectId, name) {
    const state = subjectId ? records.getIntegrationState(subjectId, name) : null;
    const settings = identity.getIntegrationSettings(userId, name);
    return { ...emptyIntegration(), ...(state || {}), settings: settings || {} };
  }

  function composeUserData(userId) {
    const subjectId = subjectOf(userId);
    if (!subjectId) return null;
    return {
      reports: records.listReports(subjectId),
      integrations: Object.fromEntries(INTEGRATION_NAMES.map((n) => [n, composeIntegration(userId, subjectId, n)]))
    };
  }

  function createUserRecord({ id = crypto.randomUUID(), name, pinHash, isAdmin, createdAt = new Date().toISOString(), failedAttempts = 0, lockedUntil = null, aiSettings = { enabled: false } }, opts) {
    const subjectId = crypto.randomUUID();
    // Records first: a crash after this leaves an unmapped subject (harmless), never a user without one.
    records.ensureSubject(subjectId);
    let result;
    try {
      result = identity.insertUser({ id, name, pinHash, isAdmin, createdAt, failedAttempts, lockedUntil, aiSettings }, subjectId, opts);
    } catch (error) {
      records.deleteSubject(subjectId);
      throw error;
    }
    if (!result.created) {
      records.deleteSubject(subjectId);
    } else {
      for (const n of INTEGRATION_NAMES) {
        records.setIntegrationState(subjectId, n, { connected: false, lastSync: null, data: {} }, { ifAbsent: true });
        identity.setIntegrationSettings(id, n, {}, { ifAbsent: true });
      }
    }
    return { id, ...result };
  }

  async function getState() {
    const users = {};
    const userData = {};
    for (const u of identity.listUsers()) {
      users[u.id] = u;
      userData[u.id] = composeUserData(u.id);
    }
    return {
      version: 2,
      metadata: {
        createdAt: identity.getMeta("created_at"),
        lastUpdatedAt: identity.lastUpdatedAt(),
        deviceId: identity.getMeta("device_id"),
        migratedFromV1: Boolean(identity.getMeta("migrated_from_v1"))
      },
      users,
      userData
    };
  }

  async function getUsers() { return identity.listUsers().map(stripPin); }
  async function getUser(userId) { const u = identity.getUser(userId); return u ? stripPin(u) : null; }
  async function getUserWithPin(userId) { return identity.getUser(userId); }

  async function createUser({ name, pinHash }) {
    const isAdmin = identity.countUsers() === 0;
    const { id } = createUserRecord({ name, pinHash, isAdmin });
    return stripPin(identity.getUser(id));
  }

  async function updateUser(userId, updates) {
    if (!identity.getUser(userId)) throw notFound();
    const fields = {};
    if (updates.name !== undefined) fields.name = updates.name;
    if (updates.pinHash !== undefined) fields.pinHash = updates.pinHash;
    return stripPin(identity.updateUser(userId, fields));
  }

  async function getUserAiSettings(userId) {
    const u = identity.getUser(userId);
    return u ? u.aiSettings || { enabled: false } : null;
  }

  async function updateUserAiSettings(userId, updates) {
    const u = identity.getUser(userId);
    if (!u) throw notFound();
    const merged = { ...(u.aiSettings || { enabled: false }), ...updates };
    identity.setAiSettings(userId, merged);
    return merged;
  }

  async function deleteUser(userId) {
    if (!identity.getUser(userId)) throw notFound();
    const subjectId = identity.deleteUser(userId);
    if (subjectId) records.deleteSubject(subjectId);
    await fs.rm(path.join(uploadsDir, userId), { recursive: true, force: true }).catch(() => {});
  }

  async function recordFailedLogin(userId) {
    const user = identity.getUser(userId);
    if (!user) return;
    const failedAttempts = (user.failedAttempts || 0) + 1;
    const fields = { failedAttempts };
    if (failedAttempts >= LOCKOUT_THRESHOLD) {
      const lockMs = Math.min(LOCKOUT_BASE_MS * 2 ** (failedAttempts - LOCKOUT_THRESHOLD), LOCKOUT_MAX_MS);
      fields.lockedUntil = new Date(Date.now() + lockMs).toISOString();
    }
    identity.updateUser(userId, fields);
  }

  async function clearFailedLogin(userId) {
    if (!identity.getUser(userId)) return;
    identity.updateUser(userId, { failedAttempts: 0, lockedUntil: null });
  }

  async function getUserData(userId) { return composeUserData(userId); }

  function requireSubject(userId) {
    const subjectId = subjectOf(userId);
    if (!subjectId) throw notFound();
    return subjectId;
  }

  async function addReport(userId, report) {
    records.addReport(requireSubject(userId), report);
    return report;
  }

  async function deleteReport(userId, reportId) {
    const subjectId = subjectOf(userId);
    const report = subjectId ? records.getReport(subjectId, reportId) : null;
    if (!report) throw httpError(404, "Report not found");
    records.removeReport(subjectId, reportId);
    if (report.storedName) {
      await fs.rm(path.join(uploadsDir, userId, path.basename(report.storedName)), { force: true }).catch(() => {});
    }
  }

  async function updateReport(userId, reportId, updates) {
    const subjectId = subjectOf(userId);
    return subjectId ? records.updateReport(subjectId, reportId, updates) : null;
  }

  async function updateIntegration(userId, name, payload) {
    if (!INTEGRATION_NAMES.includes(name)) throw new Error("Invalid integration name");
    const subjectId = requireSubject(userId);
    const current = composeIntegration(userId, subjectId, name);
    const { settings: incoming, ...rest } = payload || {};
    const { settings: _old, ...currentState } = current;
    records.setIntegrationState(subjectId, name, { ...currentState, ...rest });
    const settings = { ...(current.settings || {}), ...(incoming || {}) };
    identity.setIntegrationSettings(userId, name, settings);
    return composeIntegration(userId, subjectId, name);
  }

  function recordReportValues(userId, reports) {
    const subjectId = subjectOf(userId);
    for (const report of reports) {
      const { observations, legacy } = observationsFromReport(report);
      records.addObservations(subjectId, observations, legacy);
    }
  }

  async function migrateFromV1(v1State, defaultUserName, defaultPinHash) {
    const existing = identity.getMeta("migrated_from_v1") ? identity.listUsers()[0] : null;
    if (existing) return stripPin(existing);
    const id = crypto.randomUUID();
    createUserRecord({ id, name: defaultUserName, pinHash: defaultPinHash, isAdmin: true });
    const subjectId = subjectOf(id);
    const v1Reports = v1State.reports || [];
    // addReport puts the newest first, so insert oldest first to keep the original order.
    for (const report of [...v1Reports].reverse()) records.addReport(subjectId, report);
    for (const name of INTEGRATION_NAMES) {
      const v1 = v1State.integrations?.[name] || {};
      records.setIntegrationState(subjectId, name, { connected: v1.connected || false, lastSync: v1.lastSync || null, data: v1.data || {} });
      identity.setIntegrationSettings(id, name, v1.settings || {});
    }
    recordReportValues(id, v1Reports);
    identity.setMeta("migrated_from_v1", "1");
    return stripPin(identity.getUser(id));
  }

  // ---- whole-store operations: sync, export, import
  const exportIdentity = async () => identity.exportSnapshot();
  const exportRecords = async () => records.exportSnapshot();
  const importIdentity = async (snapshot) => identity.importSnapshot(snapshot);
  const importRecords = async (snapshot) => records.importSnapshot(snapshot);

  // Records whose subject no mapped user owns. Never shown to anyone and never deleted.
  async function getOrphans() {
    const mapped = new Set(identity.mappedSubjectIds());
    return records.subjectSummary().filter((s) => !mapped.has(s.subjectId));
  }

  // Replaces users and their data from a legacy v2 state object (the old export format).
  async function saveState(state) {
    const incoming = new Set(Object.keys(state.users));
    for (const u of identity.listUsers()) {
      if (!incoming.has(u.id)) {
        const sid = identity.deleteUser(u.id);
        if (sid) records.deleteSubject(sid);
      }
    }
    for (const [id, u] of Object.entries(state.users)) {
      if (!identity.getUser(id)) createUserRecord({ ...u, id }, { maxUsers: 1000 });
      else {
        identity.updateUser(id, { name: u.name, pinHash: u.pinHash, failedAttempts: u.failedAttempts || 0, lockedUntil: u.lockedUntil ?? null });
        identity.setAiSettings(id, u.aiSettings || { enabled: false });
      }
      const subjectId = subjectOf(id);
      for (const r of records.listReports(subjectId)) records.removeReport(subjectId, r.id);
      records.deleteUserData(subjectId);
      const data = state.userData[id] || { reports: [], integrations: {} };
      for (const report of [...(data.reports || [])].reverse()) records.addReport(subjectId, report);
      for (const name of INTEGRATION_NAMES) {
        const { settings, ...rest } = { ...emptyIntegration(), ...(data.integrations?.[name] || {}) };
        records.setIntegrationState(subjectId, name, rest);
        identity.setIntegrationSettings(id, name, settings || {});
      }
      recordReportValues(id, data.reports || []);
    }
    if (state.metadata?.migratedFromV1) identity.setMeta("migrated_from_v1", "1");
  }

  // Observation API keyed by user id, for routes and services.
  const withSubject = (fn, fallback) => (userId, ...args) => {
    const subjectId = subjectOf(userId);
    return subjectId ? fn(subjectId, ...args) : fallback;
  };
  const measures = {
    addObservations: (userId, list, legacy) => records.addObservations(requireSubject(userId), list, legacy),
    getSeries: withSubject((s, m, o) => records.getSeries(s, m, o), []),
    listMeasures: withSubject((s) => records.listMeasures(s), []),
    getRecent: withSubject((s, m, l) => records.getRecent(s, m, l), []),
    getLegacyRecords: withSubject((s) => records.getLegacyRecords(s), []),
    countObservations: (userId) => (userId ? (subjectOf(userId) ? records.countObservations(subjectOf(userId)) : 0) : records.countObservations()),
    reportIdsWithData: withSubject((s) => records.reportIdsWithData(s), []),
    deleteReportData: withSubject((s, r) => records.deleteReportData(s, r), 0),
    deleteUserData: withSubject((s) => records.deleteUserData(s), undefined),
    userIds: () => identity.listUsers().map((u) => u.id),
    markMigration: (...a) => records.markMigration(...a),
    addTimelineEvent: (userId, event) => records.addTimelineEvent(requireSubject(userId), event),
    listTimelineEvents: withSubject((s) => records.listTimelineEvents(s), []),
    deleteTimelineEvent: withSubject((s, id) => records.deleteTimelineEvent(s, id), false),
    getTimelineEventsForRange: withSubject((s, min, max) => records.getTimelineEventsForRange(s, min, max), [])
  };

  return {
    identity,
    records,
    measures,
    close() { identity.close(); records.close(); },
    getState,
    saveState,
    getUsers,
    getUser,
    getUserWithPin,
    createUser,
    updateUser,
    getUserAiSettings,
    updateUserAiSettings,
    deleteUser,
    listProfiles(ownerId) { return identity.listProfiles(ownerId); },
    getProfile(id) { return identity.getProfile(id); },
    createProfile(ownerId, { name, relationship }) {
      const id = crypto.randomUUID();
      const subjectId = crypto.randomUUID();
      records.ensureSubject(subjectId);
      identity.insertProfile({ id, ownerId, name, relationship, createdAt: new Date().toISOString() }, subjectId);
      return identity.getProfile(id);
    },
    deleteProfile(ownerId, profileId) {
      const profile = identity.getProfile(profileId);
      if (!profile || profile.ownerId !== ownerId) throw notFound();
      const subjectId = identity.deleteProfile(profileId);
      if (subjectId) {
        records.deleteUserData(subjectId);
        records.deleteSubject(subjectId);
      }
      return true;
    },
    recordFailedLogin,
    clearFailedLogin,
    getUserData,
    addReport,
    deleteReport,
    updateReport,
    updateIntegration,
    migrateFromV1,
    exportIdentity,
    exportRecords,
    importIdentity,
    importRecords,
    getOrphans,
    createUserRecord
  };
}

export { createDataStore };
