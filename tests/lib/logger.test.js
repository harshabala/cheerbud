import { describe, expect, test } from "vitest";
import { redact } from "../../src/lib/logger.js";
import { createRateLimiter } from "../../src/auth/rateLimit.js";
import { securityHeaders, createHostGuard } from "../../src/lib/security.js";

describe("logger redaction", () => {
  test("redacts secrets and health notes at any depth", () => {
    const out = redact({ user: "u1", pin: "1234", nested: { apiKey: "sk-1", ok: 1 }, list: [{ token: "t" }], notes: "glucose 99" });
    expect(out).toEqual({
      user: "u1",
      pin: "[redacted]",
      nested: { apiKey: "[redacted]", ok: 1 },
      list: [{ token: "[redacted]" }],
      notes: "[redacted]"
    });
  });
});

describe("rate limiter", () => {
  test("blocks after maxHits per key and isolates keys", () => {
    const limit = createRateLimiter({ windowMs: 60_000, maxHits: 2, keyFn: (r) => r.key });
    expect(limit({ key: "a" })).toBe(true);
    expect(limit({ key: "a" })).toBe(true);
    expect(limit({ key: "a" })).toBe(false);
    expect(limit({ key: "b" })).toBe(true);
  });

  test("window expiry frees the key", async () => {
    const limit = createRateLimiter({ windowMs: 30, maxHits: 1, keyFn: (r) => r.key });
    expect(limit({ key: "a" })).toBe(true);
    expect(limit({ key: "a" })).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(limit({ key: "a" })).toBe(true);
  });
});

describe("security helpers", () => {
  function fakeRes() {
    const headers = {};
    return { headers, setHeader: (k, v) => { headers[k] = v; }, removeHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
  }

  test("securityHeaders sets CSP, nosniff and frame protection", () => {
    const res = fakeRes();
    let called = false;
    securityHeaders({}, res, () => { called = true; });
    expect(called).toBe(true);
    expect(res.headers["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(res.headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(res.headers["X-Frame-Options"]).toBe("DENY");
  });

  test("host guard is a no-op when unset and strict when set", () => {
    const next = () => "next";
    expect(createHostGuard("")({ headers: { host: "evil.com" } }, fakeRes(), next)).toBe("next");
    const guard = createHostGuard("localhost,127.0.0.1");
    expect(guard({ headers: { host: "localhost:3000" } }, fakeRes(), next)).toBe("next");
    const res = fakeRes();
    guard({ headers: { host: "evil.com" } }, res, next);
    expect(res.code).toBe(421);
  });
});
