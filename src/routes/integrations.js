import { fetchGoogleFitSummary } from "../services/googleFitService.js";
import { fetchAppleHealthSummary } from "../services/appleHealthService.js";
import { buildLocalIntegrationFallback } from "../services/reportAnalysisService.js";
import { sanitizeIntegrationForClient } from "./reports.js";

export function registerIntegrationRoutes(app, { store, rateLimiters }) {
  app.post("/api/integrations/google-fit/sync", async (req, res) => {
    const userId = req.userId;

    const state = await store.getState();
    const userData = state.userData[userId] || { reports: [], integrations: { googleFit: {}, appleHealth: {} } };
    const existing = userData.integrations.googleFit || {};
    const settings = existing.settings || {};
    const incomingAccessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken.trim() : "";
    const accessToken = incomingAccessToken || settings.accessToken || process.env.GOOGLE_FIT_ACCESS_TOKEN || "";

    try {
      if (!accessToken) {
        const fallback = buildLocalIntegrationFallback({
          provider: "googleFit",
          reports: userData.reports
        });

        const integrationState = await store.updateIntegration(userId, "googleFit", {
          connected: fallback.totals.steps7d > 0 || fallback.totals.calories7d > 0,
          lastSync: new Date().toISOString(),
          syncMode: "report-analysis",
          data: fallback
        });

        res.json({
          integration: sanitizeIntegrationForClient("googleFit", integrationState),
          warning: "No Google Fit token configured. Loaded health data from uploaded reports."
        });
        return;
      }

      const data = await fetchGoogleFitSummary({ accessToken });

      const integrationState = await store.updateIntegration(userId, "googleFit", {
        connected: true,
        lastSync: new Date().toISOString(),
        syncMode: "google-fit-api",
        lastError: null,
        settings: {
          ...(incomingAccessToken ? { accessToken: incomingAccessToken } : {})
        },
        data
      });

      res.json({ integration: sanitizeIntegrationForClient("googleFit", integrationState) });
    } catch (error) {
      const fallback = buildLocalIntegrationFallback({
        provider: "googleFit",
        reports: userData.reports
      });

      if (fallback.totals.steps7d > 0 || fallback.totals.calories7d > 0) {
        const integrationState = await store.updateIntegration(userId, "googleFit", {
          connected: true,
          lastSync: new Date().toISOString(),
          syncMode: "report-analysis",
          lastError: error.message,
          data: fallback
        });

        res.json({
          integration: sanitizeIntegrationForClient("googleFit", integrationState),
          warning: `Google Fit API sync failed (${error.message}). Loaded uploaded report data instead.`
        });
        return;
      }

      await store.updateIntegration(userId, "googleFit", {
        connected: false,
        lastError: error.message
      });
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/integrations/apple-health/sync", async (req, res) => {
    if (!rateLimiters.default(req)) {
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    const userId = req.userId;

    const state = await store.getState();
    const userData = state.userData[userId] || { reports: [], integrations: { googleFit: {}, appleHealth: {} } };
    const existing = userData.integrations.appleHealth || {};
    const settings = existing.settings || {};

    const incomingBridgeUrl = typeof req.body?.bridgeUrl === "string" ? req.body.bridgeUrl.trim() : "";
    const incomingApiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";

    const bridgeUrl = incomingBridgeUrl || settings.bridgeUrl || process.env.APPLE_HEALTH_BRIDGE_URL || "";
    const apiKey = incomingApiKey || settings.apiKey || process.env.APPLE_HEALTH_BRIDGE_KEY || "";

    try {
      if (!bridgeUrl) {
        const fallback = buildLocalIntegrationFallback({
          provider: "appleHealth",
          reports: userData.reports
        });

        const integrationState = await store.updateIntegration(userId, "appleHealth", {
          connected: fallback.totals.steps7d > 0 || fallback.totals.sleepAvgHours > 0,
          lastSync: new Date().toISOString(),
          syncMode: "report-analysis",
          data: fallback
        });

        res.json({
          integration: sanitizeIntegrationForClient("appleHealth", integrationState),
          warning: "No Apple Health bridge configured. Loaded health data from uploaded reports."
        });
        return;
      }

      const data = await fetchAppleHealthSummary({ bridgeUrl, apiKey });

      const integrationState = await store.updateIntegration(userId, "appleHealth", {
        connected: true,
        lastSync: new Date().toISOString(),
        syncMode: "apple-health-bridge",
        lastError: null,
        settings: {
          bridgeUrl,
          ...(incomingApiKey ? { apiKey: incomingApiKey } : {})
        },
        data
      });

      res.json({ integration: sanitizeIntegrationForClient("appleHealth", integrationState) });
    } catch (error) {
      const fallback = buildLocalIntegrationFallback({
        provider: "appleHealth",
        reports: userData.reports
      });

      if (fallback.totals.steps7d > 0 || fallback.totals.sleepAvgHours > 0) {
        const integrationState = await store.updateIntegration(userId, "appleHealth", {
          connected: true,
          lastSync: new Date().toISOString(),
          syncMode: "report-analysis",
          lastError: error.message,
          data: fallback
        });

        res.json({
          integration: sanitizeIntegrationForClient("appleHealth", integrationState),
          warning: `Apple Health bridge sync failed (${error.message}). Loaded uploaded report data instead.`
        });
        return;
      }

      await store.updateIntegration(userId, "appleHealth", {
        connected: false,
        lastError: error.message
      });
      res.status(400).json({ error: error.message });
    }
  });
}
