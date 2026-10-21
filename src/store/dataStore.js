import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { createLockfile } from "./lockfile.js";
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

function createDataStore({
  storageDir = getDefaultStorageDir(),
  stateFileName = "app-state.json",
  uploadsDir = path.join(storageDir, "uploads")
} = {}) {
  const statePath = path.join(storageDir, stateFileName);
  const lockPath = path.join(storageDir, `${stateFileName}.lock`);
  const backupDir = path.join(storageDir, "backups");
  const lock = createLockfile(lockPath);
  const MAX_BACKUPS = 5;

  // Every mutator reads, changes and writes the whole state file, so run them
  // one at a time; otherwise concurrent requests overwrite each other's changes.
  let writeQueue = Promise.resolve();
  function serialized(fn) {
    return (...args) => {
      const run = writeQueue.then(() => fn(...args));
      writeQueue = run.catch(() => {});
      return run;
    };
  }

  function buildEmptyState() {
    return {
      version: 2,
      metadata: {
        createdAt: new Date().toISOString(),
        lastUpdatedAt: new Date().toISOString(),
        deviceId: crypto.randomUUID(),
        migratedFromV1: false,
      },
      users: {},
      userData: {},
    };
  }

  async function ensureDir(dir) {
    await fs.mkdir(dir, { recursive: true });
  }

  async function getBackupFiles() {
    await ensureDir(backupDir);
    const entries = await fs.readdir(backupDir);
    const backups = entries
      .filter((e) => e.startsWith(stateFileName) && e.endsWith(".json"))
      .map((e) => ({
        name: e,
        path: path.join(backupDir, e),
        time: fs.stat(path.join(backupDir, e)).then((s) => s.mtimeMs).catch(() => 0),
      }));
    for (const b of backups) {
      b.time = await b.time;
    }
    return backups.sort((a, b) => b.time - a.time);
  }

  async function createBackup(state) {
    const timestamp = Date.now();
    const backupPath = path.join(backupDir, `${stateFileName}.${timestamp}.json`);
    await ensureDir(backupDir);
    await fs.writeFile(backupPath, JSON.stringify(state, null, 2), "utf8");
    const backups = await getBackupFiles();
    const toDelete = backups.slice(MAX_BACKUPS);
    for (const b of toDelete) {
      await fs.unlink(b.path).catch(() => {});
    }
  }

  function validateState(state) {
    if (!state || typeof state !== "object") return false;
    if (state.version !== 2) return false;
    if (!state.metadata || typeof state.metadata !== "object") return false;
    if (!state.users || typeof state.users !== "object" || Array.isArray(state.users)) return false;
    if (!state.userData || typeof state.userData !== "object" || Array.isArray(state.userData)) return false;
    return true;
  }

  async function readStateFile(filePath) {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  }

  async function getState() {
    await ensureDir(storageDir);
    let mainValid = false;
    let state = null;

    try {
      state = await readStateFile(statePath);
      if (validateState(state)) {
        mainValid = true;
      }
    } catch {
      mainValid = false;
    }

    if (!mainValid) {
      const backups = await getBackupFiles();
      let restored = false;
      for (const backup of backups) {
        try {
          const backupState = await readStateFile(backup.path);
          if (validateState(backupState)) {
            const release = await lock.acquire();
            try {
              await writeState(backupState);
            } finally {
              await release();
            }
            restored = true;
            break;
          }
        } catch {
        }
      }
      if (!restored) {
        state = buildEmptyState();
        const release = await lock.acquire();
        try {
          await writeState(state);
        } finally {
          await release();
        }
      } else {
        state = await readStateFile(statePath);
      }
    }

    return state;
  }

  async function writeState(state) {
    const tmpPath = `${statePath}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(state, null, 2), "utf8");
    const fd = await fs.open(tmpPath, "r+");
    await fd.sync();
    await fd.close();
    await fs.rename(tmpPath, statePath);
  }

  async function saveState(state) {
    const release = await lock.acquire();
    try {
      state.metadata.lastUpdatedAt = new Date().toISOString();
      try {
        await createBackup(state);
      } catch (err) {
        console.warn("Backup failed:", err);
      }
      await writeState(state);
    } finally {
      await release();
    }
  }

  async function getUsers() {
    const state = await getState();
    return Object.values(state.users).map(({ pinHash, ...pub }) => pub);
  }

  async function getUser(userId) {
    const state = await getState();
    const user = state.users[userId];
    if (!user) return null;
    const { pinHash, ...pub } = user;
    return pub;
  }

  async function getUserWithPin(userId) {
    const state = await getState();
    return state.users[userId] || null;
  }

  async function createUser({ name, pinHash }) {
    const state = await getState();
    const userCount = Object.keys(state.users).length;
    if (userCount >= 6) {
      throw httpError(400, "Maximum of 6 users");
    }
    const isAdmin = userCount === 0;
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const user = {
      id: userId,
      name,
      pinHash,
      isAdmin,
      createdAt: now,
      failedAttempts: 0,
      lockedUntil: null,
      aiSettings: { enabled: false },
    };
    state.users[userId] = user;
    state.userData[userId] = {
      reports: [],
      integrations: {
        googleFit: { connected: false, lastSync: null, data: {}, settings: {} },
        appleHealth: { connected: false, lastSync: null, data: {}, settings: {} },
      },
    };
    await saveState(state);
    const { pinHash: _, ...pub } = user;
    return pub;
  }

  async function updateUser(userId, updates) {
    const state = await getState();
    const user = state.users[userId];
    if (!user) throw httpError(404, "User not found");
    if (updates.name !== undefined) user.name = updates.name;
    if (updates.pinHash !== undefined) user.pinHash = updates.pinHash;
    await saveState(state);
    const { pinHash, ...pub } = user;
    return pub;
  }

  async function getUserAiSettings(userId) {
    const state = await getState();
    const user = state.users[userId];
    if (!user) return null;
    return user.aiSettings || { enabled: false };
  }

  async function updateUserAiSettings(userId, updates) {
    const state = await getState();
    if (!state.users[userId]) throw httpError(404, "User not found");

    state.users[userId].aiSettings = {
      ...(state.users[userId].aiSettings || { enabled: false }),
      ...updates
    };

    await saveState(state);
    return state.users[userId].aiSettings;
  }

  async function deleteUser(userId) {
    const state = await getState();
    if (!state.users[userId]) throw httpError(404, "User not found");
    delete state.users[userId];
    delete state.userData[userId];
    await saveState(state);
    const userUploadsDir = path.join(uploadsDir, userId);
    await fs.rm(userUploadsDir, { recursive: true, force: true }).catch(() => {});
  }

  async function recordFailedLogin(userId) {
    const state = await getState();
    const user = state.users[userId];
    if (!user) return;
    user.failedAttempts = (user.failedAttempts || 0) + 1;
    if (user.failedAttempts >= LOCKOUT_THRESHOLD) {
      const lockMs = Math.min(LOCKOUT_BASE_MS * 2 ** (user.failedAttempts - LOCKOUT_THRESHOLD), LOCKOUT_MAX_MS);
      user.lockedUntil = new Date(Date.now() + lockMs).toISOString();
    }
    await saveState(state);
  }

  async function clearFailedLogin(userId) {
    const state = await getState();
    const user = state.users[userId];
    if (!user) return;
    user.failedAttempts = 0;
    user.lockedUntil = null;
    await saveState(state);
  }

  async function getUserData(userId) {
    const state = await getState();
    return state.userData[userId] || null;
  }

  async function addReport(userId, report) {
    const state = await getState();
    if (!state.userData[userId]) {
      state.userData[userId] = {
        reports: [],
        integrations: {
          googleFit: { connected: false, lastSync: null, data: {}, settings: {} },
          appleHealth: { connected: false, lastSync: null, data: {}, settings: {} },
        },
      };
    }
    state.userData[userId].reports.unshift(report);
    await saveState(state);
    return report;
  }

  async function deleteReport(userId, reportId) {
    const state = await getState();
    const reports = state.userData[userId]?.reports || [];
    const report = reports.find((r) => r.id === reportId);
    if (!report) throw httpError(404, "Report not found");
    state.userData[userId].reports = reports.filter((r) => r.id !== reportId);
    await saveState(state);
    if (report.storedName) {
      await fs.rm(path.join(uploadsDir, userId, path.basename(report.storedName)), { force: true }).catch(() => {});
    }
  }

  async function updateReport(userId, reportId, updates) {
    const state = await getState();
    if (!state.userData[userId]) return null;
    const report = state.userData[userId].reports.find((r) => r.id === reportId);
    if (!report) return null;
    Object.assign(report, updates);
    await saveState(state);
    return report;
  }

  async function updateIntegration(userId, name, payload) {
    if (name !== "googleFit" && name !== "appleHealth") {
      throw new Error("Invalid integration name");
    }
    const state = await getState();
    if (!state.userData[userId]) {
      state.userData[userId] = {
        reports: [],
        integrations: {
          googleFit: { connected: false, lastSync: null, data: {}, settings: {} },
          appleHealth: { connected: false, lastSync: null, data: {}, settings: {} },
        },
      };
    }
    if (!state.userData[userId].integrations[name]) {
      state.userData[userId].integrations[name] = { connected: false, lastSync: null, data: {}, settings: {} };
    }
    const current = state.userData[userId].integrations[name];
    state.userData[userId].integrations[name] = {
      ...current,
      ...payload,
      settings: { ...(current.settings || {}), ...((payload && payload.settings) || {}) },
    };
    await saveState(state);
    return state.userData[userId].integrations[name];
  }

  async function migrateFromV1(v1State, defaultUserName, defaultPinHash) {
    let state = buildEmptyState();
    try {
      const existing = await readStateFile(statePath);
      if (validateState(existing)) {
        state = existing;
      }
    } catch {
    }

    if (state.metadata.migratedFromV1) {
      const existingUser = Object.values(state.users)[0];
      return existingUser;
    }
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const user = {
      id: userId,
      name: defaultUserName,
      pinHash: defaultPinHash,
      isAdmin: true,
      createdAt: now,
      failedAttempts: 0,
      lockedUntil: null,
      aiSettings: { enabled: false },
    };
    state.users[userId] = user;
    const v1Reports = v1State.reports || [];
    const v1GoogleFit = v1State.integrations?.googleFit || {};
    const v1AppleHealth = v1State.integrations?.appleHealth || {};
    state.userData[userId] = {
      reports: v1Reports,
      integrations: {
        googleFit: {
          connected: v1GoogleFit.connected || false,
          lastSync: v1GoogleFit.lastSync || null,
          data: v1GoogleFit.data || {},
          settings: v1GoogleFit.settings || {},
        },
        appleHealth: {
          connected: v1AppleHealth.connected || false,
          lastSync: v1AppleHealth.lastSync || null,
          data: v1AppleHealth.data || {},
          settings: v1AppleHealth.settings || {},
        },
      },
    };
    state.metadata.migratedFromV1 = true;
    await saveState(state);
    const { pinHash, ...pub } = user;
    return pub;
  }

  return {
    getState,
    saveState: serialized(saveState),
    getUsers,
    getUser,
    getUserWithPin,
    createUser: serialized(createUser),
    updateUser: serialized(updateUser),
    getUserAiSettings,
    updateUserAiSettings: serialized(updateUserAiSettings),
    deleteUser: serialized(deleteUser),
    recordFailedLogin: serialized(recordFailedLogin),
    clearFailedLogin: serialized(clearFailedLogin),
    getUserData,
    addReport: serialized(addReport),
    deleteReport: serialized(deleteReport),
    updateReport: serialized(updateReport),
    updateIntegration: serialized(updateIntegration),
    migrateFromV1: serialized(migrateFromV1),
  };
}

export { createDataStore };
