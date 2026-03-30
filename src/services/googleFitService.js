const GOOGLE_FIT_AGGREGATE_URL = "https://www.googleapis.com/fitness/v1/users/me/dataset:aggregate";

function sumPointValues(points = []) {
  return points.reduce((total, point) => {
    const values = point.value || [];
    return total + values.reduce((innerTotal, value) => {
      if (typeof value.intVal === "number") return innerTotal + value.intVal;
      if (typeof value.fpVal === "number") return innerTotal + value.fpVal;
      return innerTotal;
    }, 0);
  }, 0);
}

export async function fetchGoogleFitSummary({ accessToken, days = 7 }) {
  if (!accessToken) {
    throw new Error("Google Fit access token is required.");
  }

  const endTimeMillis = Date.now();
  const startTimeMillis = endTimeMillis - days * 24 * 60 * 60 * 1000;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  let response;
  try {
    response = await fetch(GOOGLE_FIT_AGGREGATE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        aggregateBy: [
          { dataTypeName: "com.google.step_count.delta" },
          { dataTypeName: "com.google.calories.expended" }
        ],
        bucketByTime: { durationMillis: 86_400_000 },
        startTimeMillis,
        endTimeMillis
      }),
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Google Fit sync timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const details = await response.text();
    if (response.status === 401) {
      throw new Error("Google Fit token is invalid or expired. Please provide a fresh access token.");
    }
    throw new Error(`Google Fit sync failed (${response.status}): ${details}`);
  }

  const payload = await response.json();
  const trend = (payload.bucket || []).map((bucket) => {
    const dataSets = bucket.dataset || [];
    const stepsSet = dataSets.find((set) => set.dataSourceId?.includes("step_count"));
    const caloriesSet = dataSets.find((set) => set.dataSourceId?.includes("calories"));

    return {
      date: new Date(Number(bucket.startTimeMillis)).toISOString().slice(0, 10),
      steps: Math.round(sumPointValues(stepsSet?.point || [])),
      calories: Math.round(sumPointValues(caloriesSet?.point || []))
    };
  });

  const totalSteps = trend.reduce((acc, day) => acc + day.steps, 0);
  const totalCalories = trend.reduce((acc, day) => acc + day.calories, 0);

  return {
    provider: "googleFit",
    syncedAt: new Date().toISOString(),
    totals: {
      steps7d: totalSteps,
      calories7d: totalCalories
    },
    trend
  };
}
