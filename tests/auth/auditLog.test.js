import { afterEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const previousStorageDir = process.env.CHEERBUD_STORAGE_DIR;
const dirs = [];

afterEach(async () => {
  if (previousStorageDir === undefined) delete process.env.CHEERBUD_STORAGE_DIR;
  else process.env.CHEERBUD_STORAGE_DIR = previousStorageDir;
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

test("audit events are written under the configured storage dir", async () => {
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-audit-"));
  dirs.push(storageDir);
  process.env.CHEERBUD_STORAGE_DIR = storageDir;

  const { auditLog } = await import("../../src/auth/auditLog.js");
  await auditLog({ type: "LOGIN_SUCCESS", userId: "u1" });

  const lines = (await fs.readFile(path.join(storageDir, "logs", "app.log"), "utf8")).trim().split("\n");
  expect(JSON.parse(lines.at(-1))).toMatchObject({ type: "LOGIN_SUCCESS", userId: "u1" });
});
