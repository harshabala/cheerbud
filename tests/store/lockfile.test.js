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

test("acquire and release lock", async () => {
  const { createLockfile } = await import("../../src/store/lockfile.js");
  const lock = createLockfile(join(tmpDir, "test.lock"));

  const release = await lock.acquire();
  expect(typeof release).toBe("function");

  const release2 = await lock.acquire();
  await release2();
  await release();
});

test("concurrent acquire waits and succeeds", async () => {
  const { createLockfile } = await import("../../src/store/lockfile.js");
  const lock = createLockfile(join(tmpDir, "concurrent.lock"));

  const results = [];

  const p1 = lock.acquire().then((r) => {
    results.push("p1");
    return r;
  });
  const p2 = lock.acquire().then((r) => {
    results.push("p2");
    return r;
  });

  const [r1, r2] = await Promise.all([p1, p2]);

  expect(results.sort()).toEqual(["p1", "p2"]);

  await r1();
  await r2();
});
