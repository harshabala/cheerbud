import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOKEN_PATH = path.resolve(__dirname, "../../data/google-fit-tokens.json");
const DATA_DIR = path.resolve(__dirname, "../../data");

const GOOGLE_FIT_AGGREGATE_URL = "https://www.googleapis.com/fitness/v1/users/me/dataset:aggregate";

export async function loadTokens() {
  try {
    const raw = await fs.readFile(TOKEN_PATH, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function saveTokens(tokens) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(TOKEN_PATH, JSON.stringify(tokens, null, 2), "utf8");
}

export async function deleteTokens() {
  try {
    await fs.unlink(TOKEN_PATH);
  } catch {
    // file may not exist, that's fine
  }
}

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

  const response = await fetch(GOOGLE_FIT_AGGREGATE_URL, {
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
    })
  });

  if (!response.ok) {
    const details = await response.text();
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
