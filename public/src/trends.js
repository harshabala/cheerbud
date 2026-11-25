// "What changed" first screen and the per-measure trend view. Values are written with
// textContent only. Nothing here interprets a result: it describes numbers, the range
// printed on the report, and where each value was read from.
import { buildChartModel, formatNumber, renderTrendChart } from "./charts.js";

const SYNTHETIC_NOTICE = "SYNTHETIC DEMO DATA: invented values for development. These are not your readings.";

function h(doc, tag, props = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) node.appendChild(typeof c === "string" ? doc.createTextNode(c) : c);
  return node;
}

function createCategoryIcon(doc, category) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.style.verticalAlign = "-2px";
  svg.style.marginRight = "4px";

  const addPath = (d) => {
    const p = doc.createElementNS(ns, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  };

  if (category === "medication") {
    addPath("m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z");
    addPath("m8.5 8.5 7 7");
  } else if (category === "supplement") {
    addPath("M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z");
    addPath("M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12");
  } else {
    const rect = doc.createElementNS(ns, "rect");
    rect.setAttribute("width", "18");
    rect.setAttribute("height", "18");
    rect.setAttribute("x", "3");
    rect.setAttribute("y", "4");
    rect.setAttribute("rx", "2");
    svg.appendChild(rect);
    addPath("M16 2v4");
    addPath("M8 2v4");
    addPath("M3 10h18");
  }
  return svg;
}

const withUnit = (value, unit) => `${formatNumber(value)}${unit ? ` ${unit}` : ""}`;

export function describeChange(item) {
  if (item.delta === null) return typeof item.latest.value === "number" ? "First reading" : "Text finding";
  if (item.delta === 0) return "No change since the previous reading";
  const dir = item.delta > 0 ? "Up" : "Down";
  const pct = item.deltaPercent === null ? "" : ` (${Math.abs(item.deltaPercent)}%)`;
  return `${dir} ${formatNumber(Math.abs(item.delta))}${item.unit ? ` ${item.unit}` : ""}${pct} since ${item.previous.observedOn}`;
}

export function describeRange(item) {
  const r = item.latest.range;
  const printed = r?.text || [r?.low, r?.high].filter((v) => v != null).join(" to ");
  if (!item.outOfRange) return "";
  return `${item.outOfRange === "above" ? "Above" : "Below"} the range printed on the report (${printed})`;
}

export function renderChanges(doc, container, changes, { onSelect } = {}) {
  container.replaceChildren();
  if (changes.synthetic) container.appendChild(h(doc, "p", { class: "synthetic-banner", role: "note" }, SYNTHETIC_NOTICE));
  if (!changes.measures.length) {
    container.appendChild(h(doc, "p", { class: "small-text" }, "No measurements yet. Upload a report to start a history."));
    return;
  }

  const section = (title, items, empty) => {
    const list = h(doc, "ul", { class: "change-list" });
    for (const item of items) {
      const button = h(doc, "button", { type: "button", class: "change-item", "data-measure": item.measureId },
        h(doc, "span", { class: "change-name" }, item.name),
        h(doc, "span", { class: "change-value" }, typeof item.latest.value === "number" ? withUnit(item.latest.value, item.unit) : String(item.latest.valueText)),
        h(doc, "span", { class: "change-note" }, describeChange(item)),
        ...(item.outOfRange ? [h(doc, "span", { class: "change-flag" }, describeRange(item))] : []));
      if (onSelect) button.addEventListener("click", () => onSelect(item.measureId));
      list.appendChild(h(doc, "li", {}, button));
    }
    container.appendChild(h(doc, "h3", {}, title));
    container.appendChild(items.length ? list : h(doc, "p", { class: "small-text" }, empty));
  };

  section("Outside the printed range", changes.outsideRange, "Nothing in the latest readings is outside the range printed on its report. Readings with no printed range are not checked.");
  section("Changed since the previous reading", changes.changed, "No measure has two readings that differ yet.");
}

export function renderSeries(doc, container, series, { onAddEvent, onDeleteEvent } = {}) {
  container.replaceChildren();
  const synthetic = series.points.some((p) => p.provenance.sourceKind === "synthetic");
  if (synthetic) container.appendChild(h(doc, "p", { class: "synthetic-banner", role: "note" }, SYNTHETIC_NOTICE));
  container.appendChild(h(doc, "h3", {}, series.unit ? `${series.name} (${series.unit})` : series.name));

  const model = buildChartModel(series.points, undefined, series.events || []);
  if (model.empty) {
    container.appendChild(h(doc, "p", { class: "small-text" }, series.points.length ? "These are text findings, so there is no line to draw." : "No readings for this measure yet."));
  } else {
    container.appendChild(renderTrendChart(doc, model, { name: series.name, unit: series.unit }));
    container.appendChild(h(doc, "p", { class: "small-text" }, model.bands.length
      ? "Shaded band: the range printed on each report. It differs between labs, so it can change between readings."
      : "This report did not print a range, so none is shown."));
  }

  const rows = h(doc, "tbody");
  for (const p of series.points) {
    const prov = p.provenance;
    const where = prov.sourceKind === "report"
      ? `Report${prov.page ? `, page ${prov.page}` : ""}`
      : prov.sourceKind === "integration" ? `Device sync (${prov.integration})` : prov.sourceKind === "synthetic" ? "Synthetic demo" : "Entered by hand";
    rows.appendChild(h(doc, "tr", {},
      h(doc, "td", {}, p.observedOn),
      h(doc, "td", {}, typeof p.value === "number" ? withUnit(p.value, p.unit) : String(p.valueText)),
      h(doc, "td", {}, p.range?.text || "not printed"),
      h(doc, "td", {}, where),
      h(doc, "td", {}, prov.readAt ? prov.readAt.slice(0, 10) : "unknown"),
      h(doc, "td", {}, typeof prov.confidence === "number" ? `${Math.round(prov.confidence * 100)}%` : "not recorded")));
  }
  const table = h(doc, "table", { class: "provenance-table" },
    h(doc, "caption", {}, "Where each value came from"),
    h(doc, "thead", {}, h(doc, "tr", {}, ...["Date", "Value", "Printed range", "Source", "Read on", "Read confidence"].map((t) => h(doc, "th", { scope: "col" }, t)))),
    rows);
  container.appendChild(table);

  const eventsBox = h(doc, "div", { class: "timeline-events-box", style: "margin-top: 24px; border-top: 1px solid var(--border); padding-top: 16px;" },
    h(doc, "h4", {}, "Medications & Life Events on this Timeline"),
    h(doc, "p", { class: "small-text" }, "Enter start and stop dates for medicines, supplements, illness, travel, or diet changes so trends can be read against life context. Entered by hand; never inferred."));

  const evList = h(doc, "ul", { class: "timeline-events-list", style: "list-style:none;padding:0;margin:12px 0;display:grid;gap:8px;" });
  const events = series.events || [];
  if (!events.length) {
    evList.appendChild(h(doc, "li", { class: "small-text" }, "No medicines or life events logged yet for this timeline."));
  } else {
    for (const ev of events) {
      const label = ev.category === "medication" ? "Med" : ev.category === "supplement" ? "Supp" : "Event";
      const dateStr = ev.startDate + (ev.endDate ? ` to ${ev.endDate}` : " (ongoing)");
      const li = h(doc, "li", { class: "timeline-event-item", style: "display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border:1px solid var(--border);border-radius:8px;font-size:0.85rem;" },
        h(doc, "span", {},
          h(doc, "strong", {}, createCategoryIcon(doc, ev.category), `${label}: ${ev.name}`),
          ev.details ? h(doc, "span", { style: "color:var(--text-secondary);margin-left:6px;" }, `(${ev.details})`) : "",
          h(doc, "span", { style: "color:var(--muted);margin-left:8px;" }, dateStr)
        )
      );
      if (onDeleteEvent) {
        const delBtn = h(doc, "button", { type: "button", class: "btn-secondary btn-sm", style: "padding:2px 8px;font-size:0.75rem;" }, "Delete");
        delBtn.addEventListener("click", () => onDeleteEvent(ev.id));
        li.appendChild(delBtn);
      }
      evList.appendChild(li);
    }
  }
  eventsBox.appendChild(evList);

  if (onAddEvent) {
    const form = h(doc, "form", { class: "event-add-form", style: "display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:12px;" },
      h(doc, "label", { class: "small-text", style: "display:flex;flex-direction:column;gap:2px;" }, "Category",
        h(doc, "select", { name: "category", class: "input-sm" },
          h(doc, "option", { value: "medication" }, "Medication"),
          h(doc, "option", { value: "supplement" }, "Supplement"),
          h(doc, "option", { value: "event" }, "Life Event")
        )
      ),
      h(doc, "label", { class: "small-text", style: "display:flex;flex-direction:column;gap:2px;" }, "Name",
        h(doc, "input", { type: "text", name: "name", placeholder: "e.g. Metformin", required: "true", class: "input-sm" })
      ),
      h(doc, "label", { class: "small-text", style: "display:flex;flex-direction:column;gap:2px;" }, "Dose/Details",
        h(doc, "input", { type: "text", name: "details", placeholder: "e.g. 500mg daily", class: "input-sm" })
      ),
      h(doc, "label", { class: "small-text", style: "display:flex;flex-direction:column;gap:2px;" }, "Start Date",
        h(doc, "input", { type: "date", name: "startDate", required: "true", class: "input-sm" })
      ),
      h(doc, "label", { class: "small-text", style: "display:flex;flex-direction:column;gap:2px;" }, "End Date (optional)",
        h(doc, "input", { type: "date", name: "endDate", class: "input-sm" })
      ),
      h(doc, "button", { type: "submit", class: "btn-primary btn-sm", style: "padding:6px 12px;" }, "+ Add to Timeline")
    );
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const cat = form.querySelector('[name="category"]').value;
      const name = form.querySelector('[name="name"]').value;
      const details = form.querySelector('[name="details"]').value;
      const startDate = form.querySelector('[name="startDate"]').value;
      const endDate = form.querySelector('[name="endDate"]').value || null;
      if (name && startDate) {
        onAddEvent({ category: cat, name, details, startDate, endDate });
      }
    });
    eventsBox.appendChild(form);
  }

  container.appendChild(eventsBox);
}

export async function initTrends(doc, fetchJson) {
  const changesEl = doc.getElementById("changesBody");
  const seriesEl = doc.getElementById("trendDetail");
  const picker = doc.getElementById("measurePicker");
  if (!changesEl || !seriesEl || !picker) return;

  const show = async (measureId) => {
    try {
      const series = await fetchJson(`/api/measures/${encodeURIComponent(measureId)}/series`);
      renderSeries(doc, seriesEl, series, {
        onAddEvent: async (evData) => {
          await fetchJson("/api/timeline-events", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(evData)
          });
          await show(measureId);
        },
        onDeleteEvent: async (evId) => {
          await fetchJson(`/api/timeline-events/${encodeURIComponent(evId)}`, {
            method: "DELETE"
          });
          await show(measureId);
        }
      });
      picker.value = measureId;
    } catch (error) {
      seriesEl.replaceChildren(h(doc, "p", { class: "small-text" }, error.message || "Could not load this measure."));
    }
  };

  picker.onchange = () => picker.value && show(picker.value);
  try {
    const [changes, list] = await Promise.all([fetchJson("/api/changes"), fetchJson("/api/measures")]);
    renderChanges(doc, changesEl, changes, { onSelect: show });
    picker.replaceChildren(h(doc, "option", { value: "" }, "Choose a measure"),
      ...list.measures.map((m) => h(doc, "option", { value: m.measureId }, m.name)));
    if (list.measures.length) await show((changes.outsideRange[0] || changes.changed[0] || changes.measures[0]).measureId);
    else seriesEl.replaceChildren();
  } catch (error) {
    changesEl.replaceChildren(h(doc, "p", { class: "small-text" }, error.message || "Could not load measurements."));
  }
}
