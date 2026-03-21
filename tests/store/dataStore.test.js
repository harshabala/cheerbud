import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

describe("dataStore", () => {
  let tmpDir;
  let mod;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cheerbud-store-"));
    process.env.CHEERBUD_DATA_DIR = tmpDir;
    vi.resetModules();
    mod = await import("../../src/store/dataStore.js");
  });

  afterEach(async () => {
    delete process.env.CHEERBUD_DATA_DIR;
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("getState returns default state when file does not exist", async () => {
    const state = await mod.getState();
    expect(state.reports).toEqual([]);
    expect(state.integrations.googleFit).toBeDefined();
    expect(state.integrations.appleHealth).toBeDefined();
  });

  it("saveState + getState round-trip works", async () => {
    const custom = {
      reports: [{ id: "r1", name: "blood-test.pdf" }],
      integrations: {
        googleFit: { connected: true, lastSync: "2026-03-20", data: {} },
        appleHealth: { connected: false, lastSync: null, data: {} },
      },
    };
    await mod.saveState(custom);
    const loaded = await mod.getState();
    expect(loaded).toEqual(custom);
  });

  it("addReport prepends report to state", async () => {
    const report1 = { id: "r1", name: "first.pdf" };
    const report2 = { id: "r2", name: "second.pdf" };
    await mod.addReport(report1);
    await mod.addReport(report2);
    const state = await mod.getState();
    expect(state.reports[0].id).toBe("r2");
    expect(state.reports[1].id).toBe("r1");
  });

  it("updateIntegration merges data for known integration", async () => {
    await mod.updateIntegration("googleFit", {
      connected: true,
      lastSync: "2026-03-21",
    });
    const state = await mod.getState();
    expect(state.integrations.googleFit.connected).toBe(true);
    expect(state.integrations.googleFit.lastSync).toBe("2026-03-21");
    expect(state.integrations.googleFit.data).toEqual({});
  });

  it("updateIntegration with unknown name creates new entry", async () => {
    await mod.updateIntegration("fitbit", { connected: true });
    const state = await mod.getState();
    expect(state.integrations.fitbit).toEqual({ connected: true });
  });

  it("getState default state has correct shape", async () => {
    const state = await mod.getState();
    expect(state).toEqual({
      reports: [],
      integrations: {
        googleFit: { connected: false, lastSync: null, data: {} },
        appleHealth: { connected: false, lastSync: null, data: {} },
      },
    });
  });
});
