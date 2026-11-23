// Extracted report results view for CheerBud.
// Renders report metadata, extracted lab test readings, reference ranges, and provenance.
// All values are rendered with textContent only. No clinical diagnoses are made.

function h(doc, tag, props = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) {
    if (typeof c === "string") {
      node.appendChild(doc.createTextNode(c));
    } else if (c) {
      node.appendChild(c);
    }
  }
  return node;
}

export function formatBytes(bytes) {
  if (typeof bytes !== "number" || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

export function evaluateReadingStatus(reading) {
  const { value, range } = reading;
  if (typeof value !== "number" || !range) return { status: "recorded", label: "Recorded" };
  const low = typeof range.low === "number" ? range.low : null;
  const high = typeof range.high === "number" ? range.high : null;

  if (low !== null && value < low) return { status: "low", label: "Low" };
  if (high !== null && value > high) return { status: "high", label: "High" };
  if (low !== null || high !== null) return { status: "in-range", label: "In range" };
  return { status: "recorded", label: "Recorded" };
}

export function summarizeExtractedMetrics(report) {
  const analysis = report?.analysis || {};
  const metrics = analysis.metrics || {};
  const readings = Array.isArray(analysis.readings) ? analysis.readings : [];
  const parts = [];

  if (readings.length > 0) {
    parts.push(`${readings.length} lab reading${readings.length === 1 ? "" : "s"}`);
    const outOfRange = readings.filter((r) => {
      const { status } = evaluateReadingStatus(r);
      return status === "high" || status === "low";
    });
    if (outOfRange.length > 0) {
      parts.push(`${outOfRange.length} outside printed range`);
    }
  }

  if (metrics.steps) parts.push(`Steps: ${metrics.steps}`);
  if (metrics.calories) parts.push(`Calories: ${metrics.calories}`);
  if (metrics.sleepHours) parts.push(`Sleep: ${metrics.sleepHours}h`);
  if (metrics.heartRateBpm) parts.push(`Heart: ${metrics.heartRateBpm} bpm`);
  if (metrics.bloodPressure) {
    const { systolic, diastolic } = metrics.bloodPressure;
    if (systolic && diastolic) parts.push(`BP: ${systolic}/${diastolic}`);
  }
  if (metrics.glucose) parts.push(`Glucose: ${metrics.glucose} mg/dL`);
  if (metrics.weightKg) parts.push(`Weight: ${metrics.weightKg} kg`);

  return parts.length ? parts.join(" • ") : "No metrics detected";
}

export function renderReadingsTable(doc, readings = []) {
  const table = h(doc, "table", { class: "report-readings-table provenance-table" });
  const thead = h(doc, "thead", {},
    h(doc, "tr", {},
      h(doc, "th", { scope: "col" }, "Test"),
      h(doc, "th", { scope: "col" }, "Result"),
      h(doc, "th", { scope: "col" }, "Printed Range"),
      h(doc, "th", { scope: "col" }, "Status"),
      h(doc, "th", { scope: "col" }, "Source Location")
    )
  );

  const tbody = h(doc, "tbody");
  readings.forEach((reading) => {
    const { status, label: statusLabel } = evaluateReadingStatus(reading);
    const rangeText = reading.range?.text
      || (reading.range?.low != null && reading.range?.high != null
        ? `${reading.range.low} – ${reading.range.high} ${reading.unit || ""}`.trim()
        : "Not printed");

    const provenanceText = reading.provenance?.pageNum != null
      ? `Page ${reading.provenance.pageNum}${reading.provenance.line ? `, line ${reading.provenance.line}` : ""}`
      : "Report document";

    const tr = h(doc, "tr", { class: `reading-row reading-${status}` },
      h(doc, "td", { class: "reading-label" }, reading.label || reading.canonicalId || "Reading"),
      h(doc, "td", { class: "reading-value" }, `${reading.value} ${reading.unit || ""}`.trim()),
      h(doc, "td", { class: "reading-range" }, rangeText),
      h(doc, "td", { class: "reading-status" },
        h(doc, "span", { class: `badge badge-${status}` }, statusLabel)
      ),
      h(doc, "td", { class: "reading-provenance small-text" }, provenanceText)
    );
    tbody.appendChild(tr);
  });

  table.appendChild(thead);
  table.appendChild(tbody);
  return table;
}

export function renderReports(doc, container, reports = [], { onOpenReport, onDeleteReport } = {}) {
  if (!container) return;
  container.replaceChildren();

  if (!reports.length) {
    container.appendChild(h(doc, "li", { class: "small-text" }, "No reports uploaded yet."));
    return;
  }

  reports.forEach((report) => {
    const item = h(doc, "li", { class: "report-item" });
    const headerRow = h(doc, "div", { class: "report-header-row" });

    const info = h(doc, "div", { class: "report-info" });
    const title = h(doc, "strong", { class: "report-title" }, report.originalName || "Untitled report");
    const meta = h(doc, "span", { class: "small-text" },
      `${new Date(report.uploadedAt).toLocaleString()} • ${formatBytes(report.size)}`
    );
    const summary = h(doc, "span", { class: "small-text report-summary" },
      summarizeExtractedMetrics(report)
    );

    info.appendChild(title);
    info.appendChild(doc.createElement("br"));
    info.appendChild(meta);
    info.appendChild(doc.createElement("br"));
    info.appendChild(summary);

    if (report.notes) {
      info.appendChild(doc.createElement("br"));
      info.appendChild(h(doc, "span", { class: "small-text report-notes" }, `Notes: ${report.notes}`));
    }

    const actions = h(doc, "div", { class: "report-actions" });
    if (report.path) {
      const link = h(doc, "a", {
        href: report.path,
        target: "_blank",
        rel: "noreferrer",
        class: "btn-link report-view-link"
      }, "View Document");
      if (onOpenReport) {
        link.addEventListener("click", (e) => {
          e?.preventDefault?.();
          onOpenReport(report.path);
        });
      }
      actions.appendChild(link);
    }

    if (onDeleteReport && report.id) {
      const deleteBtn = h(doc, "button", {
        type: "button",
        class: "btn-link report-delete-link",
        style: "color:var(--danger);margin-left:8px;"
      }, "Delete");
      deleteBtn.addEventListener("click", (e) => {
        e?.preventDefault?.();
        onDeleteReport(report);
      });
      actions.appendChild(deleteBtn);
    }

    headerRow.appendChild(info);
    headerRow.appendChild(actions);
    item.appendChild(headerRow);

    const readings = Array.isArray(report?.analysis?.readings) ? report.analysis.readings : [];
    if (readings.length > 0) {
      const details = h(doc, "details", { class: "report-readings" });
      const summaryTag = h(doc, "summary", { class: "report-readings-summary" },
        `View extracted lab results (${readings.length} tests)`
      );
      details.appendChild(summaryTag);
      details.appendChild(renderReadingsTable(doc, readings));
      item.appendChild(details);
    }

    container.appendChild(item);
  });
}
