import path from "node:path";
import { promises as fs } from "node:fs";
import { existsSync } from "node:fs";

const ICLOUD_CONTAINER = "com~apple~CloudDocs";
const CHEERBUD_FOLDER = "CheerBud";
const SYNC_FILENAME = "app-state.json";
const CONFLICTS_FOLDER = "sync-conflicts";

export function detectICloudDrivePath(searchPath) {
  if (searchPath !== undefined) {
    return existsSync(searchPath) ? searchPath : null;
  }
  const home = process.env.HOME || "";
  const mobileDocs = path.join(home, "Library", "Mobile Documents", ICLOUD_CONTAINER);
  
  if (existsSync(mobileDocs)) {
    return mobileDocs;
  }
  return null;
}

export async function getSyncPath({ syncProvider = "icloud" } = {}) {
  if (syncProvider === "icloud") {
    const icloudPath = detectICloudDrivePath();
    if (!icloudPath) return null;
    return path.join(icloudPath, "Documents", CHEERBUD_FOLDER);
  }
  return null;
}

export async function ensureSyncDir(syncDir) {
  if (!syncDir) return;
  await fs.mkdir(syncDir, { recursive: true });
  await fs.mkdir(path.join(syncDir, CONFLICTS_FOLDER), { recursive: true });
}

export async function readRemoteState(syncDir, fileName = SYNC_FILENAME) {
  if (!syncDir) return null;
  const syncPath = path.join(syncDir, fileName);
  try {
    const stat = await fs.stat(syncPath);
    const content = await fs.readFile(syncPath, "utf8");
    const parsed = JSON.parse(content);
    return { content: parsed, modifiedAt: stat.mtime };
  } catch (err) {
    if (err?.code === "ENOENT") return null;
    throw err;
  }
}

export async function writeRemoteState(syncDir, state, fileName = SYNC_FILENAME) {
  if (!syncDir) return;
  const syncPath = path.join(syncDir, fileName);
  const tmpPath = `${syncPath}.tmp`;
  const serialized = JSON.stringify(state, null, 2);
  await fs.writeFile(tmpPath, serialized, "utf8");
  await fs.rename(tmpPath, syncPath);
}

export async function saveConflict(syncDir, conflictedState, localTimestamp, remoteTimestamp, fileName = SYNC_FILENAME) {
  if (!syncDir) return;
  const conflictsDir = path.join(syncDir, CONFLICTS_FOLDER);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const conflictName = `${path.basename(fileName, ".json")}.conflict.${timestamp}.json`;
  const conflictPath = path.join(conflictsDir, conflictName);
  await fs.writeFile(conflictPath, JSON.stringify({
    conflictedAt: new Date().toISOString(),
    localTimestamp,
    remoteTimestamp,
    state: conflictedState
  }, null, 2), "utf8");
}

export async function syncState({ localState, localTimestamp, syncDir, fileName = SYNC_FILENAME }) {
  if (!syncDir) return { action: "none", state: localState };
  await ensureSyncDir(syncDir);
  const remote = await readRemoteState(syncDir, fileName);
  if (!remote) {
    await writeRemoteState(syncDir, localState, fileName);
    return { action: "pushed", state: localState };
  }
  const remoteTime = new Date(remote.modifiedAt).getTime();
  if (localTimestamp > remoteTime) {
    await writeRemoteState(syncDir, localState, fileName);
    return { action: "pushed", state: localState };
  } else if (remoteTime > localTimestamp) {
    await saveConflict(syncDir, localState, localTimestamp, remoteTime, fileName);
    return { action: "pulled", state: remote.content };
  }
  return { action: "none", state: localState };
}
