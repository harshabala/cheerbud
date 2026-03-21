import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

describe("googleFitService", () => {
  let tmpDir;
  let mod;
  const originalFetch = global.fetch;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-gfit-"));
    process.env.CHEERBUD_DATA_DIR = tmpDir;
    vi.resetModules();
    mod = await import("../../src/services/googleFitService.js");
  });

  afterEach(async () => {
    delete process.env.CHEERBUD_DATA_DIR;
    global.fetch = originalFetch;
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe("token file I/O", () => {
    it("loadTokens returns null when token file does not exist", async () => {
      const tokens = await mod.loadTokens();
      expect(tokens).toBeNull();
    });

    it("loadTokens returns parsed tokens from file", async () => {
      const tokenData = {
        accessToken: "abc123",
        refreshToken: "def456",
        expiresAt: Date.now() + 3600000,
      };
      const tokenPath = path.join(tmpDir, "google-fit-tokens.json");
      await fs.writeFile(tokenPath, JSON.stringify(tokenData), "utf8");

      const tokens = await mod.loadTokens();
      expect(tokens).toEqual(tokenData);
    });

    it("saveTokens writes tokens readable back via loadTokens", async () => {
      const tokenData = {
        accessToken: "xyz",
        refreshToken: "uvw",
        expiresAt: Date.now() + 7200000,
      };
      await mod.saveTokens(tokenData);
      const loaded = await mod.loadTokens();
      expect(loaded).toEqual(tokenData);
    });

    it("deleteTokens removes file; calling again does not throw", async () => {
      await mod.saveTokens({ accessToken: "temp" });
      await mod.deleteTokens();
      const tokens = await mod.loadTokens();
      expect(tokens).toBeNull();
      await expect(mod.deleteTokens()).resolves.toBeUndefined();
    });
  });

  describe("buildAuthUrl", () => {
    it("returns URL with correct OAuth params", () => {
      const url = mod.buildAuthUrl({
        clientId: "my-client-id",
        redirectUri: "http://localhost:3000/callback",
        state: "csrf-token",
      });
      expect(url).toContain("https://accounts.google.com/o/oauth2/v2/auth");
      expect(url).toContain("client_id=my-client-id");
      expect(url).toContain("redirect_uri=");
      expect(url).toContain("response_type=code");
      expect(url).toContain("scope=");
      expect(url).toContain("access_type=offline");
      expect(url).toContain("prompt=consent");
      expect(url).toContain("state=csrf-token");
    });
  });

  describe("exchangeAuthCode", () => {
    it("returns mapped tokens on success", async () => {
      const mockResponse = {
        ok: true,
        json: async () => ({
          access_token: "new-access",
          refresh_token: "new-refresh",
          expires_in: 3600,
        }),
      };
      global.fetch = vi.fn().mockResolvedValue(mockResponse);

      const beforeCall = Date.now();
      const result = await mod.exchangeAuthCode({
        code: "auth-code-123",
        clientId: "cid",
        clientSecret: "csecret",
        redirectUri: "http://localhost:3000/callback",
      });

      expect(result.accessToken).toBe("new-access");
      expect(result.refreshToken).toBe("new-refresh");
      expect(result.expiresAt).toBeGreaterThanOrEqual(beforeCall + 3600 * 1000);
      expect(global.fetch).toHaveBeenCalledOnce();
    });
  });

  describe("fetchGoogleFitSummary", () => {
    it("calls Fitness API and parses bucket response", async () => {
      const mockPayload = {
        bucket: [
          {
            startTimeMillis: String(Date.now() - 86400000),
            dataset: [
              {
                dataSourceId: "derived:com.google.step_count.delta:aggregated",
                point: [{ value: [{ intVal: 5000 }] }],
              },
              {
                dataSourceId: "derived:com.google.calories.expended:aggregated",
                point: [{ value: [{ fpVal: 1800.5 }] }],
              },
            ],
          },
        ],
      };
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockPayload,
      });

      const result = await mod.fetchGoogleFitSummary({
        accessToken: "valid-token",
      });

      expect(result.provider).toBe("googleFit");
      expect(result.syncedAt).toBeDefined();
      expect(result.totals.steps7d).toBe(5000);
      expect(result.totals.calories7d).toBe(1801);
      expect(result.trend).toHaveLength(1);
      expect(result.trend[0].steps).toBe(5000);
      expect(global.fetch).toHaveBeenCalledOnce();
    });
  });

  describe("getValidAccessToken", () => {
    it("deletes tokens and returns null when refresh fails", async () => {
      const expiredTokens = {
        accessToken: "old",
        refreshToken: "old-refresh",
        expiresAt: Date.now() - 1000,
      };
      await mod.saveTokens(expiredTokens);

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        text: async () => "invalid_grant",
      });

      const result = await mod.getValidAccessToken({
        clientId: "cid",
        clientSecret: "csecret",
      });

      expect(result).toBeNull();
      const remaining = await mod.loadTokens();
      expect(remaining).toBeNull();
    });
  });
});
