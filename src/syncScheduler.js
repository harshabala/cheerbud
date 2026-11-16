import { promises as fs } from "node:fs";

import { getSyncPath, syncState } from "./services/syncService.js";

// Owns the iCloud sync config file and the periodic sync timer.
export function createSyncScheduler({ store, configFile, intervalMs, onStateReplaced = null }) {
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

  async function runCycle(syncDir) {
    const localState = await store.getState();
    const localTimestamp = new Date(localState.metadata.lastUpdatedAt).getTime();
    const result = await syncState({ localState, localTimestamp, syncDir });

    if (result.action === "pulled") {
      await store.saveState(result.state);
      if (onStateReplaced) await onStateReplaced(result.state);
    }

    return result;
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
