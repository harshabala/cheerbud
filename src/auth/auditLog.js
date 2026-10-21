import { promises as fs } from "node:fs";
import path from "node:path";

const MAX_LOG_SIZE = 5 * 1024 * 1024; // 5MB

// Resolved per call so the desktop app's storage dir (set before the server
// loads) is used instead of the process working directory.
function getLogFile() {
  const storageDir = process.env.CHEERBUD_STORAGE_DIR
    ? path.resolve(process.env.CHEERBUD_STORAGE_DIR)
    : path.join(process.cwd(), "storage");
  return path.join(storageDir, "logs", "app.log");
}

async function rotateIfNeeded(logFile) {
  try {
    const stat = await fs.stat(logFile);
    if (stat.size >= MAX_LOG_SIZE) {
      await fs.rename(logFile, `${logFile}.1`);
    }
  } catch {
    // File doesn't exist yet — no rotation needed
  }
}

export async function auditLog(event) {
  try {
    const logFile = getLogFile();
    await fs.mkdir(path.dirname(logFile), { recursive: true });
    await rotateIfNeeded(logFile);
    const line = JSON.stringify({ ...event, timestamp: new Date().toISOString() }) + "\n";
    await fs.appendFile(logFile, line, "utf8");
  } catch (err) {
    console.warn("[audit] Failed to write log:", err?.message);
  }
}
