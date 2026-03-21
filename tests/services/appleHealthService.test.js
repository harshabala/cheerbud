import { describe, it, expect } from "vitest";
import { validateAndNormalizeIngest } from "../../src/services/appleHealthService.js";

describe("appleHealthService — validateAndNormalizeIngest", () => {
  const validPayload = {
    steps7d: 50000,
    calories7d: 14000,
    sleepAvgHours: 7.5,
    trend: [
      { date: "2026-03-15", steps: 7000, calories: 2000 },
      { date: "2026-03-16", steps: 8000, calories: 2100 },
    ],
  };

  it("rejects payload missing required fields", () => {
    const result = validateAndNormalizeIngest({});
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("steps7d"),
        expect.stringContaining("calories7d"),
        expect.stringContaining("sleepAvgHours"),
        expect.stringContaining("trend"),
      ])
    );
  });

  it("rejects payload with invalid types", () => {
    const result = validateAndNormalizeIngest({
      steps7d: "lots",
      calories7d: "many",
      sleepAvgHours: "enough",
      trend: "not-an-array",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(4);
  });

  it("rejects payload with negative top-level values", () => {
    const result = validateAndNormalizeIngest({
      steps7d: -100,
      calories7d: -200,
      sleepAvgHours: -1,
      trend: [],
    });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("steps7d"),
        expect.stringContaining("calories7d"),
        expect.stringContaining("sleepAvgHours"),
      ])
    );
  });

  it("accepts valid payload and returns normalized format", () => {
    const result = validateAndNormalizeIngest(validPayload);
    expect(result.valid).toBe(true);
    expect(result.data.provider).toBe("appleHealth");
    expect(result.data.syncedAt).toBeDefined();
    expect(result.data.totals).toEqual({
      steps7d: 50000,
      calories7d: 14000,
      sleepAvgHours: 7.5,
    });
    expect(result.data.trend).toEqual(validPayload.trend);
  });

  it("validates trend array items for date format and numeric fields", () => {
    const result = validateAndNormalizeIngest({
      steps7d: 1000,
      calories7d: 500,
      sleepAvgHours: 7,
      trend: [
        { date: "not-a-date", steps: -1, calories: "abc" },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("trend[0].date"),
        expect.stringContaining("trend[0].steps"),
        expect.stringContaining("trend[0].calories"),
      ])
    );
  });
});
