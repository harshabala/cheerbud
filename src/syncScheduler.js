import { promises as fs } from "node:fs";

import { getSyncPath, syncState } from "./services/syncService.js";

// Owns the iCloud sync config file and the periodic sync timer.
export function createSyncScheduler({ store, configFile, intervalMs }) {
  let timer = null;

  async function getConfig() {
    try {
      return JSON.parse(await fs.readFile(configFile, "utf8"));
    } catch {
      return { enabled: false, provider: "icloud" };
    }
  }

  async function saveConfig(config) {
    await fs.writeFile(configFile, JSON.stringify(config, null, 2), "utf8");
  }

  // Identity and records travel as two separate snapshot files, each with its own timestamp
  // and conflict copy, so either can be synced or restored without the other.
  const parts = [
    { file: "identity.json", read: () => store.exportIdentity(), write: (snap) => store.importIdentity(snap) },
    { file: "records.json", read: () => store.exportRecords(), write: (snap) => store.importRecords(snap) }
  ];

  async function runCycle(syncDir) {
    const actions = {};
    for (const part of parts) {
      const localState = await part.read();
      const localTimestamp = new Date(localState.metadata.lastUpdatedAt).getTime();
      const result = await syncState({ localState, localTimestamp, syncDir, fileName: part.file });
      if (result.action === "pulled") await part.write(result.state);
      actions[part.file] = result.action;
    }
    const values = Object.values(actions);
    const action = values.includes("pulled") ? "pulled" : values.includes("pushed") ? "pushed" : "none";
    return { action, actions };
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  async function start() {
    stop();
    const config = await getConfig();
    if (!config.enabled) return;

    const syncDir = await getSyncPath({ syncProvider: config.provider });
    if (!syncDir) return;

    await runCycle(syncDir);

    timer = setInterval(() => {
      void runCycle(syncDir).catch((err) => {
        console.warn("[sync] Periodic sync failed:", err.message);
      });
    }, intervalMs);
  }

  return { getConfig, saveConfig, runCycle, start, stop };
}
