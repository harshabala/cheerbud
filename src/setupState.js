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

// Reads the raw state file (before the store validates or migrates it) to
// decide whether first-run setup or a legacy v1 import is needed.
export function createSetupState(stateFile) {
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

  function sanitizeUsersForClient(users = {}) {
    return Object.values(users).map(({ pinHash, ...publicUser }) => publicUser);
  }

  async function getSetupSnapshot() {
    const rawState = await readRawStateFile();

    if (isV2State(rawState)) {
      return {
        hasUsers: Object.keys(rawState.users).length > 0,
        hasLegacyData: false,
        users: sanitizeUsersForClient(rawState.users)
      };
    }

    if (isLegacyV1State(rawState)) {
      return {
        hasUsers: false,
        hasLegacyData: true,
        users: []
      };
    }

    return {
      hasUsers: false,
      hasLegacyData: false,
      users: []
    };
  }

  return { readRawStateFile, getSetupSnapshot };
}
