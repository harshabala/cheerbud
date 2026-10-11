export function initInsightsEvents() {
  const aiInsightsBtn = document.getElementById("aiInsightsBtn");
  const closeBtn = document.getElementById("closeAiPanel");
  const generateBtn = document.getElementById("generateInsightsBtn");
  const panel = document.getElementById("aiInsightsPanel");

  aiInsightsBtn?.addEventListener("click", async () => {
    document.getElementById("userDropdownMenu")?.classList.remove("open");
    await loadInsightsState();
    panel?.classList.remove("flow-hidden");
    if (typeof window.setFocusedPanel === "function") {
      window.setFocusedPanel("aiInsightsPanel");
    }
  });

  closeBtn?.addEventListener("click", () => {
    panel?.classList.add("flow-hidden");
    if (typeof window.setFocusedPanel === "function") {
      window.setFocusedPanel(null);
    }
  });

  generateBtn?.addEventListener("click", async () => {
    const textEl = document.getElementById("insightsText");
    const metaEl = document.getElementById("insightsMeta");

    showInsightState("loading");

    try {
      const data = await api("/api/insights/generate", { method: "POST" });

      showInsightState("result");
      renderMultilineText(textEl, data.insight.summary);
      metaEl.textContent = `Generated at ${new Date(data.insight.generatedAt).toLocaleString()} • ${data.insight.tokensUsed} tokens`;
    } catch (err) {
      setEmptyInsightsMessage("Could not generate insights right now. Check AI Settings and try again.");
      showInsightState("empty");
      window.showToast(err.message, "error");
    }
  });
}

export async function loadInsightsState() {
  const emptyEl = document.getElementById("insightsEmpty");
  const resultEl = document.getElementById("insightsResult");
  const textEl = document.getElementById("insightsText");
  const metaEl = document.getElementById("insightsMeta");
  const statusEl = document.getElementById("insightsToggleStatus");
  const generateBtn = document.getElementById("generateInsightsBtn");

  try {
    const data = await api("/api/insights/latest");

    const enabled = data.enabled;
    statusEl.textContent = enabled ? "AI Enabled" : "AI Disabled";
    generateBtn.style.display = enabled ? "" : "none";

    if (data.insight) {
      showInsightState("result");
      renderMultilineText(textEl, data.insight);
      metaEl.textContent = data.generatedAt ? `Generated at ${new Date(data.generatedAt).toLocaleString()}` : "";
    } else {
      setEmptyInsightsMessage(
        enabled
          ? 'No insights generated yet. Click "Generate Insights" to analyze your recent data.'
          : 'AI insights are disabled. Open "AI Settings" from the menu to enable them.'
      );
      showInsightState("empty");
    }
  } catch {
    setEmptyInsightsMessage("Could not load insights right now.");
    showInsightState("empty");
  }
}

function renderMultilineText(container, value) {
  if (!container) return;

  const lines = String(value ?? "").split("\n");
  const fragment = document.createDocumentFragment();

  lines.forEach((line, index) => {
    if (index > 0) fragment.appendChild(document.createElement("br"));
    fragment.appendChild(document.createTextNode(line));
  });

  container.replaceChildren(fragment);
}

function showInsightState(state) {
  const states = {
    empty: document.getElementById("insightsEmpty"),
    loading: document.getElementById("insightsLoading"),
    result: document.getElementById("insightsResult")
  };

  Object.entries(states).forEach(([key, element]) => {
    element?.classList.toggle("is-active", key === state);
  });
}

function setEmptyInsightsMessage(message) {
  const emptyEl = document.getElementById("insightsEmpty");
  if (!emptyEl) return;

  const text = emptyEl.querySelector(".small-text");
  if (text) {
    text.textContent = message;
  }
}
