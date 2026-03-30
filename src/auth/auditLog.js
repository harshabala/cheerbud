import { promises as fs } from "node:fs";
import path from "node:path";

const LOG_FILE = path.join(process.cwd(), "storage", "logs", "app.log");

async function ensureLogDir() {
  await fs.mkdir(path.dirname(LOG_FILE), { recursive: true });
}

export async function auditLog(event) {
  try {
    await ensureLogDir();
    const line = JSON.stringify({ ...event, timestamp: new Date().toISOString() }) + "\n";
    await fs.appendFile(LOG_FILE, line, "utf8");
  } catch (err) {
    console.warn("[audit] Failed to write log:", err?.message);
  }
}