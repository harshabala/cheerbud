import { afterEach, describe, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createTempDir } from "./helpers/server.js";
import { createDataStore } from "../src/store/dataStore.js";

const dirs = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

function run(script, args, env) {
  return execFileSync(process.execPath, [path.resolve("scripts", script), ...args], {
    env: { ...process.env, ...env },
    encoding: "utf8"
  });
}

describe("backup and restore scripts", () => {
  test("backup then restore round-trips state and uploads, keeping a safety copy", async () => {
    const storage = await createTempDir("cheerbud-bk-");
    const dest = await createTempDir("cheerbud-bk-dest-");
    dirs.push(storage, dest);
    const env = { CHEERBUD_STORAGE_DIR: storage, CHEERBUD_UPLOADS_DIR: path.join(storage, "uploads") };

    const store = createDataStore({ storageDir: storage });
    const user = await store.createUser({ name: "A", pinHash: "$2b$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234" });
    await fs.mkdir(path.join(storage, "uploads", user.id), { recursive: true });
    await fs.writeFile(path.join(storage, "uploads", user.id, "a.pdf"), "pdf");

    const out = JSON.parse(run("backup.mjs", [path.join(dest, "snap")], env).split("\n")[0]);
    expect(out.ok).toBe(true);

    await store.createUser({ name: "B", pinHash: "$2b$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234" });
    await fs.rm(path.join(storage, "uploads"), { recursive: true });

    const res = JSON.parse(run("restore.mjs", [path.join(dest, "snap")], env).split("\n")[0]);
    expect(res.ok).toBe(true);

    const restored = JSON.parse(await fs.readFile(path.join(storage, "app-state.json"), "utf8"));
    expect(Object.keys(restored.users)).toHaveLength(1);
    await expect(fs.readFile(path.join(storage, "uploads", user.id, "a.pdf"), "utf8")).resolves.toBe("pdf");
    await expect(fs.access(path.join(res.previousStateSavedTo, "app-state.json"))).resolves.toBeUndefined();
    expect((await fs.stat(path.join(storage, "app-state.json"))).mode & 0o777).toBe(0o600);
  });

  test("restore refuses an invalid backup", async () => {
    const storage = await createTempDir("cheerbud-bk-");
    const bad = await createTempDir("cheerbud-bk-bad-");
    dirs.push(storage, bad);
    await fs.writeFile(path.join(bad, "app-state.json"), JSON.stringify({ version: 2, users: {}, userData: {}, metadata: {} }));
    expect(() => run("restore.mjs", [bad], { CHEERBUD_STORAGE_DIR: storage })).toThrow();
  });

  test("preflight fails on a short pepper and passes on a good one", async () => {
    const storage = await createTempDir("cheerbud-pf-");
    dirs.push(storage);
    expect(() => run("preflight.mjs", [], { CHEERBUD_STORAGE_DIR: storage, CHEERBUD_PEPPER: "short" })).toThrow();
    const ok = run("preflight.mjs", [], { CHEERBUD_STORAGE_DIR: storage, CHEERBUD_PEPPER: "x".repeat(40) });
    expect(ok).toContain("OK");
  });
});
