#!/usr/bin/env node
// Restores app state (and uploads, when present) from a backup directory made by `npm run backup`.
// Usage: npm run restore -- <backup-dir> [--force]
// Stop the server first. The current state is copied to <storage>/pre-restore-<timestamp> before anything is replaced.
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolveStorageDir, resolveUploadsDir } from "./lib.mjs";
import { validateStateDocument } from "../src/lib/validate.js";

const args = process.argv.slice(2);
const force = args.includes("--force");
const source = args.find((a) => !a.startsWith("--"));
if (!source) {
  console.error("Usage: npm run restore -- <backup-dir> [--force]");
  process.exit(2);
}

const storageDir = resolveStorageDir();
const uploadsDir = resolveUploadsDir(storageDir);
const statePath = path.join(storageDir, "app-state.json");
const sourceDir = path.resolve(source);

let incoming;
try {
  incoming = JSON.parse(await fs.readFile(path.join(sourceDir, "app-state.json"), "utf8"));
} catch (error) {
  console.error(`Cannot read a valid app-state.json in ${sourceDir}: ${error.message}`);
  process.exit(1);
}
const check = validateStateDocument(incoming);
if (!check.ok) {
  console.error(`Backup state failed validation: ${check.error}`);
  process.exit(1);
}

try {
  await fs.access(`${statePath}.lock`);
  if (!force) {
    console.error("A lock file exists; the server may be running. Stop it (or pass --force if the lock is stale).");
    process.exit(1);
  }
} catch {
  // no lock: good
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const safety = path.join(storageDir, `pre-restore-${stamp}`);
await fs.mkdir(safety, { recursive: true, mode: 0o700 });
await fs.copyFile(statePath, path.join(safety, "app-state.json")).catch((e) => {
  if (e?.code !== "ENOENT") throw e;
});

await fs.mkdir(storageDir, { recursive: true, mode: 0o700 });
const tmp = `${statePath}.restore.tmp`;
await fs.copyFile(path.join(sourceDir, "app-state.json"), tmp);
await fs.chmod(tmp, 0o600);
await fs.rename(tmp, statePath);

const backupUploads = path.join(sourceDir, "uploads");
try {
  await fs.access(backupUploads);
  await fs.cp(backupUploads, uploadsDir, { recursive: true, force: true });
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

console.log(JSON.stringify({ ok: true, restoredFrom: sourceDir, previousStateSavedTo: safety }));
