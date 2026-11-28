const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_LOCAL_MODEL = "llama3.2";
const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434/api/chat";

export function buildInsightsPrompt(userData) {
  const lines = [
    "You are a friendly health assistant analyzing a user's health data. Provide clear, non-alarming insights.",
    "Rules: Cite the exact report name, date, and value for every claim. Never diagnose or advise treatment; describe what changed and suggest discussing with a clinician."
  ];
  
  lines.push("\n## Activity Data (Last 7 Days)");
  
  const totals = { steps: 0, calories: 0 };
  
  const gfData = userData.integrations?.googleFit?.data?.totals || {};
  const ahData = userData.integrations?.appleHealth?.data?.totals || {};
  
  totals.steps += Number(gfData.steps7d || 0) + Number(ahData.steps7d || 0);
  totals.calories += Number(gfData.calories7d || 0) + Number(ahData.calories7d || 0);
  
  for (const report of (userData.reports || [])) {
    const metrics = report.analysis?.metrics || {};
    totals.steps += Number(metrics.steps || 0);
    totals.calories += Number(metrics.calories || 0);
  }
  
  lines.push(`- Total Steps: ${totals.steps.toLocaleString()}`);
  lines.push(`- Total Calories: ${totals.calories.toLocaleString()}`);
  
  const sleepHours = userData.integrations?.appleHealth?.data?.totals?.sleepAvgHours;
  if (sleepHours) {
    lines.push(`- Average Sleep: ${Number(sleepHours).toFixed(1)} hours`);
  }
  
  lines.push("\n## Recent Reports");
  const recentReports = (userData.reports || []).slice(0, 5);
  for (const report of recentReports) {
    const name = report.originalName || "Unnamed report";
    const date = report.analysis?.date || (report.uploadedAt ? report.uploadedAt.slice(0, 10) : "unknown date");
    const readings = report.analysis?.readings || [];
    if (readings.length > 0) {
      lines.push(`- ${name} (${date}):`);
      for (const r of readings) {
        const label = r.name || r.measureId;
        const unit = r.unit ? ` ${r.unit}` : "";
        const range = r.rangeText ? ` [ref: ${r.rangeText}]` : "";
        const page = r.page ? ` (p.${r.page})` : "";
        lines.push(`  - ${label}: ${r.value}${unit}${range}${page}`);
      }
      continue;
    }

    const metrics = report.analysis?.metrics || {};
    const parts = [];
    if (metrics.steps) parts.push(`${metrics.steps.toLocaleString()} steps`);
    if (metrics.calories) parts.push(`${metrics.calories} cal`);
    if (metrics.heartRateBpm) parts.push(`${metrics.heartRateBpm} bpm`);
    if (metrics.glucoseMgDl) parts.push(`glucose ${metrics.glucoseMgDl} mg/dL`);
    if (metrics.weightKg) parts.push(`${metrics.weightKg} kg`);
    
    const metricsStr = parts.length > 0 ? ` (${parts.join(", ")})` : " (no metrics detected)";
    lines.push(`- ${name} (${date})${metricsStr}`);
  }
  
  lines.push("\nPlease provide:");
  lines.push("1. A brief summary of the overall health trends, citing exact report names, dates, and values");
  lines.push("2. Any notable findings or patterns with citations to the source report and value");
  lines.push("3. 2-3 suggested questions to discuss with a doctor (framed positively, never as diagnoses)");
  
  return lines.join("\n");
}

export async function generateInsights(prompt, { apiKey, model, provider = "openai", localUrl } = {}) {
  if (provider === "local") {
    return generateLocalInsights(prompt, { model: model || DEFAULT_LOCAL_MODEL, localUrl });
  }

  if (!apiKey) {
    const providerName = provider === "gemini" ? "Gemini" : "OpenAI";
    throw new Error(`${providerName} API key required. Set ${providerName.toUpperCase()}_API_KEY environment variable or enter your key in Settings.`);
  }
  
  if (provider === "gemini") {
    return generateGeminiInsights(prompt, { apiKey, model: model || "gemini-2.0-flash" });
  }
  
  return generateOpenAIInsights(prompt, { apiKey, model: model || DEFAULT_OPENAI_MODEL });
}

async function generateLocalInsights(prompt, { model, localUrl }) {
  const endpoint = localUrl || process.env.OLLAMA_URL || DEFAULT_OLLAMA_URL;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: "system", content: "You are CheerBud, a friendly local health assistant. Cite the exact report, date, and value for every claim. Never diagnose or advise treatment." },
          { role: "user", content: prompt }
        ]
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Local model error (${response.status}): ${details}`);
  }

  const payload = await response.json();
  const summary = payload.message?.content || payload.response || "";

  return {
    summary,
    model,
    generatedAt: new Date().toISOString(),
    tokensUsed: payload.eval_count || 0
  };
}

async function generateOpenAIInsights(prompt, { apiKey, model }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  
  let response;
  try {
    response = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "You are CheerBud, a friendly health assistant. Provide clear, actionable, non-alarming health insights. Never diagnose. Always suggest discussing with a healthcare provider." },
          { role: "user", content: prompt }
        ],
        max_tokens: 800,
        temperature: 0.7
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
  
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`LLM API error (${response.status}): ${details}`);
  }
  
  const payload = await response.json();
  const summary = payload.choices?.[0]?.message?.content || "";
  
  return {
    summary,
    model,
    generatedAt: new Date().toISOString(),
    tokensUsed: payload.usage?.total_tokens || 0
  };
}

async function generateGeminiInsights(prompt, { apiKey, model }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  
  let response;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [{
          parts: [{ text: prompt }]
        }],
        systemInstruction: {
          parts: [{ text: "You are CheerBud, a friendly health assistant. Provide clear, actionable, non-alarming health insights. Never diagnose. Always suggest discussing with a healthcare provider." }]
        },
        generationConfig: {
          maxOutputTokens: 800,
          temperature: 0.7
        }
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
  
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${details}`);
  }
  
  const payload = await response.json();
  const summary = payload.candidates?.[0]?.content?.parts?.[0]?.text || "";
  
  return {
    summary,
    model,
    generatedAt: new Date().toISOString(),
    tokensUsed: payload.usageMetadata?.totalTokenCount || 0
  };
}

export async function generateAndStoreInsights(userData, { apiKey, model, provider } = {}) {
  const prompt = buildInsightsPrompt(userData);
  const result = await generateInsights(prompt, { apiKey, model, provider });
  
  return {
    prompt,
    ...result
  };
}