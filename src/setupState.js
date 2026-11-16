import { promises as fs } from "node:fs";

export function isV2State(state) {
  return Boolean(
    state &&
      typeof state === "object" &&
      state.version === 2 &&
      state.metadata &&
      typeof state.metadata === "object" &&
      state.users &&
      typeof state.users === "object" &&
      !Array.isArray(state.users) &&
      state.userData &&
      typeof state.userData === "object" &&
      !Array.isArray(state.userData)
  );
}

function isLegacyV1State(state) {
  return Boolean(
    state &&
      typeof state === "object" &&
      !Array.isArray(state) &&
      (Array.isArray(state.reports) || state.integrations)
  );
}

// Decides whether first-run setup or a legacy v1 import is needed. Users live in the identity
// store; the old app-state.json is only read to find a legacy v1 file that still needs importing
// (a v2 file is moved into the stores by migrateLegacyStorage at startup).
export function createSetupState(stateFile, { store }) {
  async function readRawStateFile() {
    try {
      return JSON.parse(await fs.readFile(stateFile, "utf8"));
    } catch (error) {
      if (error?.code === "ENOENT" || error instanceof SyntaxError) {
        return null;
      }
      throw error;
    }
  }

  async function getSetupSnapshot() {
    const users = await store.getUsers();
    if (users.length > 0) {
      return { hasUsers: true, hasLegacyData: false, users };
    }

    const rawState = await readRawStateFile();
    if (isLegacyV1State(rawState)) {
      return { hasUsers: false, hasLegacyData: true, users: [] };
    }

    return { hasUsers: false, hasLegacyData: false, users: [] };
  }

  return { readRawStateFile, getSetupSnapshot };
}
