import { open, readFile, unlink } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";

export function createLockfile(lockPath) {
  const RETRY_DELAY_MS = 25;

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
          await delay(RETRY_DELAY_MS);
        }
      }
    },
  };
}
