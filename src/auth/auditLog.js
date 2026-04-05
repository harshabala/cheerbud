import { promises as fs } from "node:fs";
import path from "node:path";

const LOG_FILE = path.join(process.cwd(), "storage", "logs", "app.log");
const MAX_LOG_SIZE = 5 * 1024 * 1024; // 5MB

async function ensureLogDir() {
  await fs.mkdir(path.dirname(LOG_FILE), { recursive: true });
}

async function rotateIfNeeded() {
  try {
    const stat = await fs.stat(LOG_FILE);
    if (stat.size >= MAX_LOG_SIZE) {
      const rotated = `${LOG_FILE}.1`;
      await fs.rename(LOG_FILE, rotated);
    }
  } catch {
    // File doesn't exist yet — no rotation needed
  }
}

export async function auditLog(event) {
  try {
    await ensureLogDir();
    await rotateIfNeeded();
    const line = JSON.stringify({ ...event, timestamp: new Date().toISOString() }) + "\n";
    await fs.appendFile(LOG_FILE, line, "utf8");
  } catch (err) {
    console.warn("[audit] Failed to write log:", err?.message);
  }
}
