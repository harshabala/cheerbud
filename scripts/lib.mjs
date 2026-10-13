import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Mirrors src/server.js: CHEERBUD_STORAGE_DIR, otherwise the repository root.
export function resolveStorageDir() {
  return process.env.CHEERBUD_STORAGE_DIR
    ? path.resolve(process.env.CHEERBUD_STORAGE_DIR)
    : path.resolve(here, "..");
}

export function resolveUploadsDir(storageDir) {
  return process.env.CHEERBUD_UPLOADS_DIR
    ? path.resolve(process.env.CHEERBUD_UPLOADS_DIR)
    : path.join(storageDir, "uploads");
}

export const BACKUPS_DIRNAME = "manual-backups";
