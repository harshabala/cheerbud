const ALLOWED_CATEGORIES = new Set(["medication", "supplement", "event"]);

async function resolveTargetId(req, store) {
  const ownerId = req.userId;
  const targetId = req.headers["x-profile-id"] || req.query.profileId || ownerId;
  if (targetId === ownerId) return ownerId;

  const profile = await store.getProfile(targetId);
  if (!profile || profile.ownerId !== ownerId) {
    const error = new Error("Not authorized for this profile");
    error.status = 403;
    throw error;
  }
  return targetId;
}

export function registerEventRoutes(app, { store, measureStore, requireSession }) {
  app.get("/api/timeline-events", requireSession, async (req, res) => {
    try {
      const targetId = await resolveTargetId(req, store);
      const events = measureStore.listTimelineEvents(targetId);
      res.json({ events });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });

  app.post("/api/timeline-events", requireSession, async (req, res) => {
    try {
      const targetId = await resolveTargetId(req, store);
      const { category, name, details, startDate, endDate } = req.body || {};

      if (!category || !ALLOWED_CATEGORIES.has(category)) {
        return res.status(400).json({ error: "category must be medication, supplement, or event" });
      }
      if (!name || typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ error: "name is required" });
      }
      if (!startDate || typeof startDate !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(startDate)) {
        return res.status(400).json({ error: "valid startDate (YYYY-MM-DD) is required" });
      }
      if (endDate && !/^\d{4}-\d{2}-\d{2}/.test(endDate)) {
        return res.status(400).json({ error: "endDate must be YYYY-MM-DD format" });
      }

      const event = measureStore.addTimelineEvent(targetId, {
        category,
        name: name.trim(),
        details: (details || "").trim(),
        startDate: startDate.slice(0, 10),
        endDate: endDate ? endDate.slice(0, 10) : null
      });

      res.status(201).json({ event });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });

  app.delete("/api/timeline-events/:id", requireSession, async (req, res) => {
    try {
      const targetId = await resolveTargetId(req, store);
      const eventId = req.params.id;
      const deleted = measureStore.deleteTimelineEvent(targetId, eventId);
      if (!deleted) {
        return res.status(404).json({ error: "Event not found" });
      }
      res.json({ ok: true });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });
}
