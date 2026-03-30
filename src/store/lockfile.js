import { promises as fs } from "fs";

export function createLockfile(lockPath) {
  let lockHeld = false;
  let currentRelease = null;
  let lockFd = null;

  return {
    async acquire() {
      if (currentRelease) {
        return currentRelease;
      }

      lockFd = await fs.open(lockPath, "a");
      lockHeld = true;

      currentRelease = async () => {
        if (!lockHeld) return;

        lockHeld = false;
        currentRelease = null;

        if (lockFd) {
          await lockFd.close();
          lockFd = null;
        }
      };

      return currentRelease;
    },
  };
}
