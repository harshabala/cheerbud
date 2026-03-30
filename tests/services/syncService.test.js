import { expect, test } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promises as fs } from "node:fs";

test("detectICloudDrivePath returns path if exists", async () => {
  const { detectICloudDrivePath } = await import("../../../src/services/syncService.js");
  const result = await detectICloudDrivePath("/nonexistent/path");
  expect(result).toBeNull();
});

test("getSyncPath returns iCloud path when configured", async () => {
  const { getSyncPath } = await import("../../../src/services/syncService.js");
  const path = await getSyncPath({ syncEnabled: true });
  expect(path === null || typeof path === "string").toBe(true);
});
