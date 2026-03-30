import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fallbackDesktopStorageDir = __dirname.includes(".asar")
  ? path.join(os.homedir(), "Library", "Application Support", "CheerBud Health", "storage")
  : null;
const configuredStorageDir = process.env.CHEERBUD_STORAGE_DIR
  ? path.resolve(process.env.CHEERBUD_STORAGE_DIR)
  : fallbackDesktopStorageDir
    ? fallbackDesktopStorageDir
  : null;

const stateFilePath = process.env.CHEERBUD_STATE_FILE
  ? path.resolve(process.env.CHEERBUD_STATE_FILE)
  : configuredStorageDir
    ? path.join(configuredStorageDir, "app-state.json")
    : path.resolve(__dirname, "../../data/app-state.json");

const defaultState = {
  reports: [],
  integrations: {
    googleFit: { connected: false, lastSync: null, data: {}, settings: {} },
    appleHealth: { connected: false, lastSync: null, data: {}, settings: {} }
  }
};

function normalizeState(state = {}) {
  const safe = state && typeof state === "object" ? state : {};
  const integrations = safe.integrations && typeof safe.integrations === "object" ? safe.integrations : {};

  return {
    reports: Array.isArray(safe.reports) ? safe.reports : [],
    integrations: {
      googleFit: {
        ...defaultState.integrations.googleFit,
        ...(integrations.googleFit || {}),
        settings: {
          ...(defaultState.integrations.googleFit.settings || {}),
          ...((integrations.googleFit && integrations.googleFit.settings) || {})
        }
      },
      appleHealth: {
        ...defaultState.integrations.appleHealth,
        ...(integrations.appleHealth || {}),
        settings: {
          ...(defaultState.integrations.appleHealth.settings || {}),
          ...((integrations.appleHealth && integrations.appleHealth.settings) || {})
        }
      }
    }
  };
}

async function ensureStateFile() {
  await fs.mkdir(path.dirname(stateFilePath), { recursive: true });

  try {
    await fs.access(stateFilePath);
  } catch {
    await fs.writeFile(stateFilePath, JSON.stringify(defaultState, null, 2), "utf8");
  }
}

export async function getState() {
  await ensureStateFile();
  const raw = await fs.readFile(stateFilePath, "utf8");
  return normalizeState(JSON.parse(raw));
}

export async function saveState(state) {
  const normalized = normalizeState(state);
  await fs.writeFile(stateFilePath, JSON.stringify(normalized, null, 2), "utf8");
}

export async function addReport(report) {
  const state = await getState();
  state.reports.unshift(report);
  await saveState(state);
  return report;
}

export async function updateIntegration(name, payload) {
  const state = await getState();
  const current = state.integrations[name] || {};

  state.integrations[name] = {
    ...current,
    ...payload,
    settings: {
      ...(current.settings || {}),
      ...((payload && payload.settings) || {})
    }
  };
  await saveState(state);
  return state.integrations[name];
}
