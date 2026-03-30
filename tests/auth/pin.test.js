import { expect, test } from "vitest";

const PEPPER = "test-pepper-32-chars-minimum!!!!";

test("hashPin creates bcrypt hash with pepper", async () => {
  const { hashPin } = await import("../../src/auth/pin.js");
  const hash = await hashPin("1234", PEPPER);
  expect(hash).toMatch(/^\$2[aby]?\$/);
  expect(hash.length).toBeGreaterThan(50);
});

test("verifyPin returns true for correct PIN", async () => {
  const { hashPin, verifyPin } = await import("../../src/auth/pin.js");
  const hash = await hashPin("1234", PEPPER);
  const result = await verifyPin("1234", hash, PEPPER);
  expect(result).toBe(true);
});

test("verifyPin returns false for incorrect PIN", async () => {
  const { hashPin, verifyPin } = await import("../../src/auth/pin.js");
  const hash = await hashPin("1234", PEPPER);
  const result = await verifyPin("9999", hash, PEPPER);
  expect(result).toBe(false);
});

test("hashPin throws if PIN not 4-6 digits", async () => {
  const { hashPin } = await import("../../src/auth/pin.js");
  await expect(hashPin("123", PEPPER)).rejects.toThrow("PIN must be 4-6 digits");
  await expect(hashPin("1234567", PEPPER)).rejects.toThrow("PIN must be 4-6 digits");
  await expect(hashPin("abcde", PEPPER)).rejects.toThrow("PIN must be 4-6 digits");
});

test("verifyPin returns false for invalid PIN format", async () => {
  const { hashPin, verifyPin } = await import("../../src/auth/pin.js");
  const hash = await hashPin("1234", PEPPER);
  const result = await verifyPin("abcde", hash, PEPPER);
  expect(result).toBe(false);
});