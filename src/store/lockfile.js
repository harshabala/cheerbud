import { open, readFile, stat, unlink } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";

// A lock older than staleMs was left by a process that died while holding it;
// state writes take milliseconds, so reclaiming it is safe.
export function createLockfile(lockPath, { staleMs = 30_000 } = {}) {
  const RETRY_DELAY_MS = 25;

  async function removeIfStale() {
    try {
      const { mtimeMs } = await stat(lockPath);
      if (Date.now() - mtimeMs > staleMs) {
        await unlink(lockPath);
        return true;
      }
    } catch (err) {
      if (err?.code === "ENOENT") return true;
      throw err;
    }
    return false;
  }

  return {
    async acquire() {
      while (true) {
        try {
          const fd = await open(lockPath, "wx");
          const token = randomUUID();
          const contents = `${token}\n`;

          try {
            await fd.writeFile(contents, "utf8");
            await fd.sync();
          } catch (err) {
            await fd.close().catch(() => {});
            await unlink(lockPath).catch(() => {});
            throw err;
          }

          let released = false;

          return async function release() {
            if (released) return;
            released = true;

            try {
              await fd.close();
            } catch {
            }

            try {
              const current = await readFile(lockPath, "utf8");
              if (current === contents) {
                await unlink(lockPath);
              }
            } catch (err) {
              if (err?.code !== "ENOENT") {
                throw err;
              }
            }
          };
        } catch (err) {
          if (err?.code !== "EEXIST") {
            throw err;
          }
          if (await removeIfStale()) continue;
          await delay(RETRY_DELAY_MS);
        }
      }
    },
  };
}
