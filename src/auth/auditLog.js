import { promises as fs } from "node:fs";
import path from "node:path";
import { logger, errorFields } from "../lib/logger.js";

const MAX_LOG_SIZE = 5 * 1024 * 1024; // 5MB
const KEEP_ROTATED = 3;

// Resolved per call so CHEERBUD_STORAGE_DIR can be set after import (Electron, tests).
function logFile() {
  const base = process.env.CHEERBUD_STORAGE_DIR
    ? path.resolve(process.env.CHEERBUD_STORAGE_DIR)
    : path.join(process.cwd(), "storage");
  return path.join(base, "logs", "app.log");
}

async function rotateIfNeeded(file) {
  try {
    const stat = await fs.stat(file);
    if (stat.size < MAX_LOG_SIZE) return;
    for (let i = KEEP_ROTATED - 1; i >= 1; i -= 1) {
      await fs.rename(`${file}.${i}`, `${file}.${i + 1}`).catch(() => {});
    }
    await fs.rename(file, `${file}.1`);
  } catch {
    // File doesn't exist yet — no rotation needed
  }
}

export async function auditLog(event) {
  try {
    const file = logFile();
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await rotateIfNeeded(file);
    const line = JSON.stringify({ ...event, timestamp: new Date().toISOString() }) + "\n";
    await fs.appendFile(file, line, { encoding: "utf8", mode: 0o600 });
  } catch (err) {
    logger.warn("audit log write failed", errorFields(err));
  }
}
