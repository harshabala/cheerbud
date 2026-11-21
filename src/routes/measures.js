import { getCatalogue } from "../catalogue/index.js";
import { buildChanges } from "../services/changesService.js";

// Read-only views over the user's own time series. Every query is scoped to the
// signed-in user's id.
export function registerMeasureRoutes(app, { measureStore, rateLimiters, requireRateLimit }) {
  const guard = (_req, res, next) => (measureStore ? next() : res.status(503).json({ error: "Time-series database unavailable" }));
  const limit = requireRateLimit(rateLimiters.default);

  app.get("/api/changes", limit, guard, (req, res) => {
    const targetId = req.headers["x-profile-id"] || req.query.profileId || req.userId;
    res.json(buildChanges(measureStore, targetId));
  });

  app.get("/api/measures", limit, guard, (req, res) => {
    const targetId = req.headers["x-profile-id"] || req.query.profileId || req.userId;
    const catalogue = getCatalogue();
    res.json({
      catalogueVersion: catalogue.version,
      measures: measureStore.listMeasures(targetId).map((m) => {
        const entry = catalogue.getEntry(m.measureId);
        return { ...m, name: entry?.name || m.measureId, category: entry?.category || null, unit: entry?.unit ?? null };
      })
    });
  });

  app.get("/api/measures/:id/series", limit, guard, (req, res) => {
    const targetId = req.headers["x-profile-id"] || req.query.profileId || req.userId;
    const catalogue = getCatalogue();
    const entry = catalogue.getEntry(req.params.id);
    if (!entry) return res.status(404).json({ error: "Unknown measure" });
    const { from, to } = req.query;
    const valid = (v) => v === undefined || /^\d{4}-\d{2}-\d{2}$/.test(String(v));
    if (!valid(from) || !valid(to)) return res.status(400).json({ error: "from and to must be YYYY-MM-DD" });
    const points = measureStore.getSeries(targetId, entry.id, { from, to });
    const events = measureStore.listTimelineEvents ? measureStore.listTimelineEvents(targetId) : [];
    res.json({
      measureId: entry.id, name: entry.name, unit: entry.unit, valueType: entry.value_type,
      points,
      events
    });
  });
}
