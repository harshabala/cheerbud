import { describe, expect, test } from "vitest";
import {
  validateName,
  validateNotes,
  validateApiSecret,
  validateHttpUrl,
  validateEnum,
  validateId,
  validateStateDocument,
  stripControl
} from "../../src/lib/validate.js";

const hash = "$2b$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234";
function goodState() {
  return {
    version: 2,
    metadata: {},
    users: { u1: { id: "u1", name: "A", pinHash: hash, isAdmin: true } },
    userData: { u1: { reports: [{ id: "r1", storedName: "abc-123.pdf" }], integrations: {} } }
  };
}

describe("validators", () => {
  test("validateName trims, strips control characters, bounds length", () => {
    expect(validateName("  Ada \u0007 Lovelace ")).toEqual({ ok: true, value: "Ada Lovelace" });
    expect(validateName("").ok).toBe(false);
    expect(validateName(42).ok).toBe(false);
    expect(validateName("x".repeat(51)).ok).toBe(false);
  });

  test("validateNotes enforces type and length", () => {
    expect(validateNotes("ok").ok).toBe(true);
    expect(validateNotes("   ").ok).toBe(false);
    expect(validateNotes({}).ok).toBe(false);
    expect(validateNotes("n".repeat(2001)).ok).toBe(false);
  });

  test("validateApiSecret rejects whitespace, control chars and oversize values", () => {
    expect(validateApiSecret("sk-abc123").ok).toBe(true);
    expect(validateApiSecret("has space").ok).toBe(false);
    expect(validateApiSecret("bad\nline").ok).toBe(false);
    expect(validateApiSecret("k".repeat(513)).ok).toBe(false);
  });

  test("validateHttpUrl only allows http(s) without credentials", () => {
    expect(validateHttpUrl("http://192.168.1.5:8080/bridge").ok).toBe(true);
    expect(validateHttpUrl("file:///etc/passwd").ok).toBe(false);
    expect(validateHttpUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateHttpUrl("https://user:pw@host/").ok).toBe(false);
    expect(validateHttpUrl("not a url").ok).toBe(false);
  });

  test("validateEnum and validateId", () => {
    expect(validateEnum("openai", ["openai", "gemini"], "provider").ok).toBe(true);
    expect(validateEnum("evil", ["openai"], "provider").ok).toBe(false);
    expect(validateId("a1b2-c3").ok).toBe(true);
    expect(validateId("../etc").ok).toBe(false);
    expect(validateId("").ok).toBe(false);
  });

  test("stripControl removes only control characters", () => {
    expect(stripControl("a\u0000b\u007fc\td")).toBe("abcd");
  });
});

describe("validateStateDocument", () => {
  test("accepts a well-formed state", () => {
    expect(validateStateDocument(goodState()).ok).toBe(true);
  });

  test.each([
    ["wrong version", (s) => { s.version = 1; }],
    ["no users", (s) => { s.users = {}; s.userData = {}; }],
    ["user id mismatch", (s) => { s.users.u1.id = "other"; }],
    ["plaintext pin hash", (s) => { s.users.u1.pinHash = "1234"; }],
    ["no admin", (s) => { s.users.u1.isAdmin = false; }],
    ["traversal in stored file name", (s) => { s.userData.u1.reports[0].storedName = "../../etc/passwd"; }],
    ["orphan userData", (s) => { s.userData.ghost = { reports: [], integrations: {} }; }],
    ["missing reports", (s) => { s.userData.u1.reports = "nope"; }]
  ])("rejects %s", (_label, mutate) => {
    const state = goodState();
    mutate(state);
    expect(validateStateDocument(state).ok).toBe(false);
  });

  test("rejects more than six users", () => {
    const state = goodState();
    for (let i = 0; i < 6; i += 1) {
      state.users[`x${i}`] = { id: `x${i}`, name: "N", pinHash: hash };
      state.userData[`x${i}`] = { reports: [], integrations: {} };
    }
    expect(validateStateDocument(state).ok).toBe(false);
  });
});
