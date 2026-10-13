import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { createLockfile } from "./lockfile.js";
import { logger, errorFields } from "../lib/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

function createDataStore({ storageDir = getDefaultStorageDir(), stateFileName = "app-state.json" } = {}) {
  const statePath = path.join(storageDir, stateFileName);
  const lockPath = path.join(storageDir, `${stateFileName}.lock`);
  const backupDir = path.join(storageDir, "backups");
  const uploadsDir = path.join(storageDir, "uploads");
  const lock = createLockfile(lockPath);
  const MAX_BACKUPS = 5;
  const FILE_MODE = 0o600;
  const DIR_MODE = 0o700;

  // In-process mutation queue: every read-modify-write runs one at a time so concurrent
  // requests cannot overwrite each other's changes (the lockfile only guards the write itself).
  let queue = Promise.resolve();
  function serial(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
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
    await fs.mkdir(dir, { recursive: true, mode: DIR_MODE });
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
    await fs.writeFile(backupPath, JSON.stringify(state, null, 2), { encoding: "utf8", mode: FILE_MODE });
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
    await fs.writeFile(tmpPath, JSON.stringify(state, null, 2), { encoding: "utf8", mode: FILE_MODE });
    const fd = await fs.open(tmpPath, "r+");
    await fd.sync();
    await fd.close();
    await fs.rename(tmpPath, statePath);
  }

  async function saveStateUnlocked(state) {
    if (!validateState(state)) throw new Error("Invalid state shape");
    const release = await lock.acquire();
    try {
      state.metadata.lastUpdatedAt = new Date().toISOString();
      try {
        await createBackup(state);
      } catch (err) {
        logger.warn("state backup failed", errorFields(err));
      }
      await writeState(state);
    } finally {
      await release();
    }
  }

  function saveState(state) {
    return serial(() => saveStateUnlocked(state));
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

  function createUser({ name, pinHash }) {
    return serial(async () => {
      const state = await getState();
      const userCount = Object.keys(state.users).length;
      if (userCount >= 6) {
        throw new Error("Maximum of 6 users");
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
      await saveStateUnlocked(state);
      const { pinHash: _, ...pub } = user;
      return pub;
    });
  }

  function updateUser(userId, updates) {
    return serial(async () => {
      const state = await getState();
      const user = state.users[userId];
      if (!user) throw new Error("User not found");
      if (updates.name !== undefined) user.name = updates.name;
      if (updates.pinHash !== undefined) user.pinHash = updates.pinHash;
      await saveStateUnlocked(state);
      const { pinHash, ...pub } = user;
      return pub;
    });
  }

  async function getUserAiSettings(userId) {
    const state = await getState();
    const user = state.users[userId];
    if (!user) return null;
    return user.aiSettings || { enabled: false };
  }

  function updateUserAiSettings(userId, updates) {
    return serial(async () => {
      const state = await getState();
      if (!state.users[userId]) throw new Error("User not found");

      state.users[userId].aiSettings = {
        ...(state.users[userId].aiSettings || { enabled: false }),
        ...updates
      };

      await saveStateUnlocked(state);
      return state.users[userId].aiSettings;
    });
  }

  function deleteUser(userId) {
    return serial(async () => {
      const state = await getState();
      if (!state.users[userId]) throw new Error("User not found");
      delete state.users[userId];
      delete state.userData[userId];
      await saveStateUnlocked(state);
      const userUploadsDir = path.join(uploadsDir, userId);
      await fs.rm(userUploadsDir, { recursive: true, force: true }).catch(() => {});
    });
  }

  function recordFailedLogin(userId) {
    return serial(async () => {
      const state = await getState();
      const user = state.users[userId];
      if (!user) return;
      user.failedAttempts = (user.failedAttempts || 0) + 1;
      if (user.failedAttempts >= 5) {
        // Escalating lockout: 30s at 5 failures, doubling each further failure, capped at 15 minutes.
        const steps = Math.min(user.failedAttempts - 5, 5);
        const lockMs = Math.min(30_000 * 2 ** steps, 15 * 60_000);
        user.lockedUntil = new Date(Date.now() + lockMs).toISOString();
      }
      await saveStateUnlocked(state);
    });
  }

  function clearFailedLogin(userId) {
    return serial(async () => {
      const state = await getState();
      const user = state.users[userId];
      if (!user) return;
      user.failedAttempts = 0;
      user.lockedUntil = null;
      await saveStateUnlocked(state);
    });
  }

  async function getUserData(userId) {
    const state = await getState();
    return state.userData[userId] || null;
  }

  function addReport(userId, report) {
    return serial(async () => {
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
      await saveStateUnlocked(state);
      return report;
    });
  }

  function deleteReport(userId, reportId) {
    return serial(async () => {
      const state = await getState();
      if (!state.userData[userId]) throw new Error("User data not found");
      state.userData[userId].reports = state.userData[userId].reports.filter((r) => r.id !== reportId);
      await saveStateUnlocked(state);
    });
  }

  function updateReport(userId, reportId, updates) {
    return serial(async () => {
      const state = await getState();
      if (!state.userData[userId]) return null;
      const report = state.userData[userId].reports.find((r) => r.id === reportId);
      if (!report) return null;
      Object.assign(report, updates);
      await saveStateUnlocked(state);
      return report;
    });
  }

  function updateIntegration(userId, name, payload) {
    return serial(async () => {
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
      await saveStateUnlocked(state);
      return state.userData[userId].integrations[name];
    });
  }

  function migrateFromV1(v1State, defaultUserName, defaultPinHash) {
    return serial(async () => {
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
      await saveStateUnlocked(state);
      const { pinHash, ...pub } = user;
      return pub;
    });
  }

  return {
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
    recordFailedLogin,
    clearFailedLogin,
    getUserData,
    addReport,
    deleteReport,
    updateReport,
    updateIntegration,
    migrateFromV1,
  };
}

export { createDataStore };
