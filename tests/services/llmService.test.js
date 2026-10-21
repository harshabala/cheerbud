import { afterEach, expect, test, vi } from "vitest";

test("buildInsightsPrompt creates a prompt from user data", async () => {
  const { buildInsightsPrompt } = await import("../../src/services/llmService.js");
  
  const userData = {
    reports: [
      { originalName: "lab1.pdf", analysis: { metrics: { steps: 8000, calories: 2100 } } }
    ],
    integrations: {
      googleFit: { data: { totals: { steps7d: 56000, calories7d: 14700 } } },
      appleHealth: { data: { totals: { sleepAvgHours: 7.2 } } }
    }
  };
  
  const prompt = buildInsightsPrompt(userData);
  expect(prompt).toContain("64,000");
  expect(prompt).toContain("8,000");
  expect(prompt).toContain("7.2 hours");
  expect(prompt).toContain("Recent Reports");
});

test("buildInsightsPrompt handles empty data", async () => {
  const { buildInsightsPrompt } = await import("../../src/services/llmService.js");
  
  const prompt = buildInsightsPrompt({ reports: [], integrations: {} });
  expect(prompt).toContain("0");
  expect(prompt).toContain("Recent Reports");
});

test("generateInsights throws without API key", async () => {
  const { generateInsights } = await import("../../src/services/llmService.js");
  
  await expect(generateInsights("test")).rejects.toThrow("API key required");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("generateInsights sends the Gemini key in a header, not the URL", async () => {
  const { generateInsights } = await import("../../src/services/llmService.js");
  const fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text: "Looks good" }] } }] })
  }));
  vi.stubGlobal("fetch", fetchMock);

  const result = await generateInsights("prompt", { apiKey: "test-gemini-key", provider: "gemini" });

  expect(result.summary).toBe("Looks good");
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).not.toContain("test-gemini-key");
  expect(options.headers["x-goog-api-key"]).toBe("test-gemini-key");
});
