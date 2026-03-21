import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = process.env.CHEERBUD_DATA_DIR
  || path.resolve(__dirname, "../../data");
const stateFilePath = path.join(DATA_DIR, "app-state.json");

const defaultState = {
  reports: [],
  integrations: {
    googleFit: { connected: false, lastSync: null, data: {} },
    appleHealth: { connected: false, lastSync: null, data: {} }
  }
};

async function ensureStateFile() {
  try {
    await fs.access(stateFilePath);
  } catch {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(stateFilePath, JSON.stringify(defaultState, null, 2), "utf8");
  }
}

export async function getState() {
  await ensureStateFile();
  const raw = await fs.readFile(stateFilePath, "utf8");
  return JSON.parse(raw);
}

export async function saveState(state) {
  await fs.writeFile(stateFilePath, JSON.stringify(state, null, 2), "utf8");
}

export async function addReport(report) {
  const state = await getState();
  state.reports.unshift(report);
  await saveState(state);
  return report;
}

export async function updateIntegration(name, payload) {
  const state = await getState();
  state.integrations[name] = {
    ...state.integrations[name],
    ...payload
  };
  await saveState(state);
  return state.integrations[name];
}
