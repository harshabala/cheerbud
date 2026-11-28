import { generateAndStoreInsights } from "../services/llmService.js";

const AI_PROVIDERS = ["openai", "gemini", "local"];

// API keys are write-only from the client's point of view.
function publicAiSettings(settings) {
  if (!settings) return settings;
  const { apiKey, ...rest } = settings;
  return { ...rest, hasApiKey: Boolean(apiKey) };
}

export function registerInsightRoutes(app, { store, rateLimiters, requireRateLimit }) {
  app.get("/api/insights/settings", requireRateLimit(rateLimiters.default), async (req, res) => {
    const settings = await store.getUserAiSettings(req.userId);
    res.json({ settings: publicAiSettings(settings) });
  });

  app.patch("/api/insights/settings", async (req, res) => {
    const { enabled, provider, apiKey, liteParseEnabled } = req.body || {};

    if (provider !== undefined && !AI_PROVIDERS.includes(provider)) {
      return res.status(400).json({ error: `provider must be one of: ${AI_PROVIDERS.join(", ")}` });
    }

    const updates = {};
    if (typeof enabled === "boolean") updates.enabled = enabled;
    if (provider) updates.provider = provider;
    if (apiKey) updates.apiKey = apiKey;
    if (typeof liteParseEnabled === "boolean") updates.liteParseEnabled = liteParseEnabled;

    const settings = await store.updateUserAiSettings(req.userId, updates);
    res.json({ settings: publicAiSettings(settings) });
  });

  app.post("/api/insights/generate", async (req, res) => {
    const aiSettings = await store.getUserAiSettings(req.userId);

    if (!aiSettings.enabled) {
      return res.status(403).json({ error: "AI insights are disabled. Enable them in Settings." });
    }

    const userData = await store.getUserData(req.userId);
    const isLocal = aiSettings.provider === "local";
    const isGemini = aiSettings.provider === "gemini";
    const apiKey = aiSettings.apiKey || (isGemini ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY);

    if (!isLocal && !apiKey) {
      const providerName = isGemini ? "Gemini" : "OpenAI";
      return res.status(400).json({
        error: `No ${providerName} API key configured. Add ${providerName.toUpperCase()}_API_KEY env var or enter your key in Settings.`
      });
    }

    try {
      const result = await generateAndStoreInsights(userData, { apiKey, provider: aiSettings.provider });

      await store.updateUserAiSettings(req.userId, {
        lastInsight: result.summary,
        lastInsightAt: result.generatedAt
      });

      res.json({ insight: result });
    } catch (err) {
      res.status(500).json({ error: `Insights generation failed: ${err.message}` });
    }
  });

  app.get("/api/insights/latest", async (req, res) => {
    const aiSettings = await store.getUserAiSettings(req.userId);

    res.json({
      insight: aiSettings.lastInsight || null,
      generatedAt: aiSettings.lastInsightAt || null,
      enabled: aiSettings.enabled || false
    });
  });
}
