import { expect, test } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promises as fs } from "node:fs";

test("detectICloudDrivePath returns null when the path does not exist", async () => {
  const { detectICloudDrivePath } = await import("../../src/services/syncService.js");
  const result = await detectICloudDrivePath("/nonexistent/path");
  expect(result).toBeNull();
});

test("getSyncPath returns the CheerBud iCloud documents folder", async () => {
  const { getSyncPath } = await import("../../src/services/syncService.js");
  const result = await getSyncPath({ syncProvider: "icloud" });
  expect(result === null || result.endsWith("/Documents/CheerBud")).toBe(true);
});

test("syncState saves a conflict snapshot before pulling newer remote data", async () => {
  const { ensureSyncDir, writeRemoteState, syncState } = await import("../../src/services/syncService.js");
  const syncDir = await fs.mkdtemp(join(tmpdir(), "cheerbud-sync-"));

  try {
    await ensureSyncDir(syncDir);
    const remoteState = {
      version: 2,
      metadata: { lastUpdatedAt: "2026-04-05T00:00:01.000Z" },
      users: { remote: { id: "remote" } },
      userData: {}
    };

    await writeRemoteState(syncDir, remoteState);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const result = await syncState({
      syncDir,
      localState: {
        version: 2,
        metadata: { lastUpdatedAt: "2026-04-05T00:00:00.000Z" },
        users: { local: { id: "local" } },
        userData: {}
      },
      localTimestamp: new Date("2026-04-05T00:00:00.000Z").getTime()
    });

    expect(result.action).toBe("pulled");

    const conflictsDir = join(syncDir, "sync-conflicts");
    const conflictFiles = await fs.readdir(conflictsDir);
    expect(conflictFiles.length).toBe(1);

    const conflict = JSON.parse(await fs.readFile(join(conflictsDir, conflictFiles[0]), "utf8"));
    expect(conflict.state.users.local).toBeDefined();
  } finally {
    await fs.rm(syncDir, { recursive: true, force: true });
  }
});
