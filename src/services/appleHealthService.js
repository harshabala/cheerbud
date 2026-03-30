export async function fetchAppleHealthSummary({ bridgeUrl, apiKey }) {
  if (!bridgeUrl) {
    throw new Error(
      "Apple Health bridge URL is required. Direct Apple Health cloud API access is not available for web apps."
    );
  }

  const normalizedUrl = bridgeUrl.endsWith("/") ? `${bridgeUrl}summary?range=7d` : `${bridgeUrl}/summary?range=7d`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  let response;
  try {
    response = await fetch(normalizedUrl, {
      headers: {
        ...(apiKey ? { "x-api-key": apiKey } : {})
      },
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Apple Health bridge request timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Apple Health bridge sync failed (${response.status}): ${details}`);
  }

  const payload = await response.json();
  const normalized = payload?.data && typeof payload.data === "object" ? payload.data : payload;

  return {
    provider: "appleHealth",
    syncedAt: new Date().toISOString(),
    totals: {
      steps7d: Number(normalized.steps7d || 0),
      calories7d: Number(normalized.calories7d || 0),
      sleepAvgHours: Number(normalized.sleepAvgHours || 0)
    },
    trend: Array.isArray(normalized.trend) ? normalized.trend : []
  };
}
