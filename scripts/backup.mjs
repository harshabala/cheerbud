#!/usr/bin/env node
// Creates a consistent snapshot of app state and uploaded reports.
// Usage: npm run backup [-- <destination-dir>]   (default: <storage>/manual-backups/<timestamp>)
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolveStorageDir, resolveUploadsDir, BACKUPS_DIRNAME } from "./lib.mjs";

const storageDir = resolveStorageDir();
const uploadsDir = resolveUploadsDir(storageDir);
const statePath = path.join(storageDir, "app-state.json");

try {
  await fs.access(statePath);
} catch {
  console.error(`No state file at ${statePath}; nothing to back up.`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dest = path.resolve(process.argv[2] || path.join(storageDir, BACKUPS_DIRNAME, stamp));
await fs.mkdir(dest, { recursive: true, mode: 0o700 });

// Read-then-write gives a point-in-time copy because the server replaces the state file atomically.
const state = await fs.readFile(statePath);
JSON.parse(state.toString("utf8"));
await fs.writeFile(path.join(dest, "app-state.json"), state, { mode: 0o600 });

let files = 0;
try {
  await fs.cp(uploadsDir, path.join(dest, "uploads"), { recursive: true });
  files = (await fs.readdir(path.join(dest, "uploads"), { recursive: true })).length;
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

console.log(JSON.stringify({ ok: true, destination: dest, uploadEntries: files }));
console.log("Backups contain PIN hashes, API keys and health data. Store them encrypted and access-controlled.");
