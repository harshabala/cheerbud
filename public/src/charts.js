// Hand-drawn SVG trend charts. No libraries, no network. The model functions are pure
// so they can be tested without a browser; renderTrendChart only turns a model into DOM.
const SVG_NS = "http://www.w3.org/2000/svg";

export const CHART = { width: 640, height: 260, left: 52, right: 16, top: 16, bottom: 34 };

function dayNumber(iso) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

// Round tick values (1, 2, 5 times a power of ten) covering [min, max].
export function niceTicks(min, max, target = 5) {
  if (!(max > min)) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(1, target - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((f) => f * mag).find((s) => s >= raw) || 10 * mag;
  const start = Math.floor(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 0.999; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

export function formatNumber(v) {
  if (!Number.isFinite(v)) return "";
  return Number(v.toPrecision(4)).toString();
}

// points: [{ observedOn, value, range: {low, high, text}|null, provenance }]
// Only numeric points are drawn. The shaded band is the range printed on each report.
// events: [{ category: 'medication'|'supplement'|'event', name, details, startDate, endDate }]
export function buildChartModel(points, boxOrEvents = CHART, maybeEvents = []) {
  const box = Array.isArray(boxOrEvents) ? CHART : (boxOrEvents || CHART);
  const rawEvents = Array.isArray(boxOrEvents) ? boxOrEvents : (maybeEvents || []);

  const numeric = (points || []).filter((p) => typeof p.value === "number" && Number.isFinite(p.value));
  if (!numeric.length) return { empty: true, points: [], bands: [], yTicks: [], xTicks: [], line: "", events: [] };

  const innerW = box.width - box.left - box.right;
  const innerH = box.height - box.top - box.bottom;
  const days = numeric.map((p) => dayNumber(p.observedOn));
  const minDay = Math.min(...days);
  const maxDay = Math.max(...days);
  const spanDays = Math.max(maxDay - minDay, 1);

  const ys = numeric.map((p) => p.value);
  for (const p of numeric) {
    if (Number.isFinite(p.range?.low)) ys.push(p.range.low);
    if (Number.isFinite(p.range?.high)) ys.push(p.range.high);
  }
  const yTicks = niceTicks(Math.min(...ys), Math.max(...ys));
  const yMin = yTicks[0];
  const yMax = yTicks[yTicks.length - 1];

  const x = (day) => box.left + (numeric.length === 1 ? innerW / 2 : ((day - minDay) / spanDays) * innerW);
  const y = (v) => box.top + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

  const dots = numeric.map((p, i) => {
    const flag = p.range && ((Number.isFinite(p.range.low) && p.value < p.range.low) || (Number.isFinite(p.range.high) && p.value > p.range.high));
    return { x: x(days[i]), y: y(p.value), value: p.value, observedOn: p.observedOn, outside: Boolean(flag), source: p.provenance?.sourceKind || null };
  });

  // Each report's printed range holds until the next reading.
  const bands = [];
  numeric.forEach((p, i) => {
    const r = p.range;
    if (!r || (!Number.isFinite(r.low) && !Number.isFinite(r.high))) return;
    const last = i + 1 >= numeric.length;
    // The final reading's band has no later reading to end at, so it gets a short stub that stays inside the plot.
    const x0 = last ? Math.min(dots[i].x, box.left + innerW - 24) : dots[i].x;
    const x1 = last ? x0 + 24 : dots[i + 1].x;
    const top = Number.isFinite(r.high) ? y(r.high) : box.top;
    const bottom = Number.isFinite(r.low) ? y(r.low) : box.top + innerH;
    if (x1 > x0) bands.push({ x: x0, y: top, width: x1 - x0, height: Math.max(bottom - top, 0), text: r.text || null });
  });

  // Timeline events (medications, supplements, illness/diet events) drawn against the date span
  const chartEvents = [];
  for (const ev of rawEvents) {
    if (!ev.startDate) continue;
    const sDay = dayNumber(ev.startDate);
    const eDay = ev.endDate ? dayNumber(ev.endDate) : maxDay;
    if (sDay > maxDay || eDay < minDay) continue;

    const clampedStart = Math.max(sDay, minDay);
    const clampedEnd = Math.min(eDay, maxDay);
    const x0 = x(clampedStart);
    const x1 = ev.endDate ? x(clampedEnd) : box.left + innerW;
    const width = Math.max(x1 - x0, 2);

    chartEvents.push({
      ...ev,
      x: x0,
      width,
      isRange: Boolean(ev.endDate && ev.endDate !== ev.startDate),
      isOngoing: !ev.endDate
    });
  }

  const fmtDate = (d) => new Date(d * 86_400_000).toISOString().slice(0, 10);
  const xTicks = numeric.length === 1
    ? [{ x: dots[0].x, label: numeric[0].observedOn }]
    : [0, 0.5, 1].map((f) => ({ x: x(minDay + spanDays * f), label: fmtDate(Math.round(minDay + spanDays * f)) }));

  return {
    empty: false,
    box,
    points: dots,
    bands,
    events: chartEvents,
    yTicks: yTicks.map((v) => ({ y: y(v), label: formatNumber(v) })),
    xTicks,
    line: dots.length > 1 ? dots.map((d, i) => `${i ? "L" : "M"}${d.x.toFixed(1)} ${d.y.toFixed(1)}`).join(" ") : ""
  };
}

export function describeChart(name, unit, model) {
  if (model.empty) return `${name}: no numeric readings.`;
  const n = model.points.length;
  const first = model.points[0];
  const last = model.points[n - 1];
  const suffix = unit ? ` ${unit}` : "";
  if (n === 1) return `${name}: one reading, ${formatNumber(first.value)}${suffix} on ${first.observedOn}.`;
  return `${name}: ${n} readings from ${first.observedOn} (${formatNumber(first.value)}${suffix}) to ${last.observedOn} (${formatNumber(last.value)}${suffix}).`;
}

export function renderTrendChart(doc, model, { name, unit } = {}) {
  const el = (tag, attrs = {}, text) => {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const b = CHART;
  const svg = el("svg", { viewBox: `0 0 ${b.width} ${b.height}`, class: "trend-svg", role: "img", "aria-label": describeChart(name, unit, model) });
  if (model.empty) return svg;

  for (const t of model.yTicks) {
    svg.appendChild(el("line", { x1: b.left, x2: b.width - b.right, y1: t.y, y2: t.y, class: "trend-grid" }));
    svg.appendChild(el("text", { x: b.left - 6, y: t.y + 4, class: "trend-axis", "text-anchor": "end" }, t.label));
  }
  for (const band of model.bands) {
    const rect = el("rect", { x: band.x, y: band.y, width: band.width, height: band.height, class: "trend-band" });
    rect.appendChild(el("title", {}, band.text ? `Range printed on the report: ${band.text}` : "Range printed on the report"));
    svg.appendChild(rect);
  }

  const innerH = b.height - b.top - b.bottom;
  for (const ev of (model.events || [])) {
    const eventClass = ev.category === "medication" ? "trend-event-med" : ev.category === "supplement" ? "trend-event-supp" : "trend-event-life";
    if (ev.isRange) {
      const rect = el("rect", { x: ev.x, y: b.top, width: ev.width, height: innerH, class: `trend-event-band ${eventClass}` });
      const desc = `${ev.name}${ev.details ? ` (${ev.details})` : ""}: ${ev.startDate} to ${ev.endDate}`;
      rect.appendChild(el("title", {}, desc));
      svg.appendChild(rect);
    }
    const line = el("line", { x1: ev.x, x2: ev.x, y1: b.top, y2: b.top + innerH, class: `trend-event-line ${eventClass}` });
    const desc = `${ev.category.toUpperCase()}: ${ev.name}${ev.details ? ` (${ev.details})` : ""}${ev.isOngoing ? ` (started ${ev.startDate}, ongoing)` : ` (${ev.startDate}${ev.endDate ? ` to ${ev.endDate}` : ""})`}`;
    line.appendChild(el("title", {}, desc));
    svg.appendChild(line);

    const label = el("text", { x: ev.x + 3, y: b.top + 12, class: `trend-event-tag ${eventClass}` }, ev.name);
    label.appendChild(el("title", {}, desc));
    svg.appendChild(label);
  }
  for (const t of model.xTicks) {
    svg.appendChild(el("text", { x: t.x, y: b.height - 10, class: "trend-axis", "text-anchor": "middle" }, t.label));
  }
  if (model.line) svg.appendChild(el("path", { d: model.line, class: "trend-line", fill: "none" }));
  for (const p of model.points) {
    const dot = el("circle", { cx: p.x, cy: p.y, r: 4.5, class: p.outside ? "trend-dot trend-dot-outside" : "trend-dot" });
    dot.appendChild(el("title", {}, `${p.observedOn}: ${formatNumber(p.value)}${unit ? ` ${unit}` : ""}${p.outside ? " (outside the range printed on the report)" : ""}`));
    svg.appendChild(dot);
  }
  return svg;
}
