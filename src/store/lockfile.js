import { open } from "node:fs/promises";

export function createLockfile(lockPath) {
  let lockFd = null;
  let released = false;

  async function release() {
    if (released || lockFd === null) return;
    released = true;
    const fd = lockFd;
    lockFd = null;
    try {
      await fd.close();
    } catch {
    }
  }

  return {
    async acquire() {
      if (lockFd !== null) return release;

      lockFd = await open(lockPath, "a");
      released = false;

      return release;
    },
  };
}
