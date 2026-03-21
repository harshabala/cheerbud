import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = process.env.CHEERBUD_DATA_DIR
  || path.resolve(__dirname, "../../data");
const TOKEN_PATH = path.join(DATA_DIR, "google-fit-tokens.json");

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

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_FIT_SCOPE = "https://www.googleapis.com/auth/fitness.activity.read";

export function buildAuthUrl({ clientId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_FIT_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeAuthCode({ code, clientId, clientSecret, redirectUri }) {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code"
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token exchange failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000
  };
}

export async function refreshAccessToken({ refreshToken, clientId, clientSecret }) {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token"
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token refresh failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  return {
    accessToken: data.access_token,
    refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000
  };
}

export async function getValidAccessToken({ clientId, clientSecret }) {
  const tokens = await loadTokens();
  if (!tokens) return null;

  if (Date.now() < tokens.expiresAt - 60_000) {
    return tokens.accessToken;
  }

  try {
    const refreshed = await refreshAccessToken({
      refreshToken: tokens.refreshToken,
      clientId,
      clientSecret
    });
    await saveTokens(refreshed);
    return refreshed.accessToken;
  } catch {
    await deleteTokens();
    return null;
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
