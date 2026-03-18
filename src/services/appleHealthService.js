export async function fetchAppleHealthSummary({ bridgeUrl, apiKey }) {
  if (!bridgeUrl) {
    throw new Error(
      "Apple Health bridge URL is required. Direct Apple Health cloud API access is not available for web apps."
    );
  }

  const normalizedUrl = bridgeUrl.endsWith("/") ? `${bridgeUrl}summary?range=7d` : `${bridgeUrl}/summary?range=7d`;

  const response = await fetch(normalizedUrl, {
    headers: {
      ...(apiKey ? { "x-api-key": apiKey } : {})
    }
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Apple Health bridge sync failed (${response.status}): ${details}`);
  }

  const payload = await response.json();

  return {
    provider: "appleHealth",
    syncedAt: new Date().toISOString(),
    totals: {
      steps7d: Number(payload.steps7d || 0),
      calories7d: Number(payload.calories7d || 0),
      sleepAvgHours: Number(payload.sleepAvgHours || 0)
    },
    trend: Array.isArray(payload.trend) ? payload.trend : []
  };
}
