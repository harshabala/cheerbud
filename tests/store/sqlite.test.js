import { expect, test } from "vitest";
import { loadSqlite, MIN_NODE } from "../../src/store/sqlite.js";
import { readFileSync } from "node:fs";

test("loadSqlite returns the module on a runtime that has it", () => {
  expect(typeof loadSqlite().DatabaseSync).toBe("function");
});

test("a runtime without node:sqlite gets a message that names the fix", () => {
  const missing = () => { throw new Error("No such built-in module: node:sqlite"); };
  expect(() => loadSqlite(missing)).toThrow(new RegExp(`node:sqlite.*Node\\.js ${MIN_NODE.replace(".", "\\.")} or newer`));
  expect(() => loadSqlite(missing)).toThrow(/No such built-in module/);
});

test("package.json declares the minimum Node version", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  expect(pkg.engines.node).toBe(`>=${MIN_NODE}`);
});
