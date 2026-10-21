import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { promises as fs } from "node:fs";
import { expect, test, afterAll, beforeEach } from "vitest";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const tmpDir = join(__dirname, "../../test-tmp/lockfile");

beforeEach(async () => {
  await fs.mkdir(tmpDir, { recursive: true });
});

afterAll(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("acquire and release lock", async () => {
  const { createLockfile } = await import("../../src/store/lockfile.js");
  const lock = createLockfile(join(tmpDir, "test.lock"));

  const release = await lock.acquire();
  expect(typeof release).toBe("function");
  await release();

  const release2 = await lock.acquire();
  expect(typeof release2).toBe("function");
  await release2();
});

test("a second acquire on the same lockfile waits for release", async () => {
  const { createLockfile } = await import("../../src/store/lockfile.js");
  const lock = createLockfile(join(tmpDir, "concurrent.lock"));

  const release = await lock.acquire();
  const secondAcquire = lock.acquire();

  const completedBeforeRelease = await Promise.race([secondAcquire.then(() => true), delay(50).then(() => false)]);
  expect(completedBeforeRelease).toBe(false);

  await release();

  const release2 = await secondAcquire;
  expect(typeof release2).toBe("function");
  await release2();
});

test("separate lockfile instances contend through the lock file", async () => {
  const { createLockfile } = await import("../../src/store/lockfile.js");
  const lock1 = createLockfile(join(tmpDir, "disk.lock"));
  const lock2 = createLockfile(join(tmpDir, "disk.lock"));

  const release1 = await lock1.acquire();
  const secondAcquire = lock2.acquire();

  const completedBeforeRelease = await Promise.race([secondAcquire.then(() => true), delay(50).then(() => false)]);
  expect(completedBeforeRelease).toBe(false);

  await release1();

  const release2 = await secondAcquire;
  expect(typeof release2).toBe("function");
  await release2();
});

test("a stale lock left behind by a crashed process is reclaimed", async () => {
  const { createLockfile } = await import("../../src/store/lockfile.js");
  const lockPath = join(tmpDir, "stale.lock");
  await fs.writeFile(lockPath, "crashed-owner\n", "utf8");
  const longAgo = new Date(Date.now() - 60_000);
  await fs.utimes(lockPath, longAgo, longAgo);

  const lock = createLockfile(lockPath, { staleMs: 1_000 });
  const acquired = await Promise.race([lock.acquire(), delay(1_000).then(() => null)]);
  expect(typeof acquired).toBe("function");
  await acquired();
});
