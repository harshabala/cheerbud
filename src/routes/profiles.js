export function registerProfileRoutes(app, { store, requireSession }) {
  app.get("/api/profiles", requireSession, async (req, res) => {
    const ownerId = req.userId;
    const user = await store.getUser(ownerId);
    const familyProfiles = await store.listProfiles(ownerId);

    const profiles = [
      { id: ownerId, name: user?.name || "Me", relationship: "Self", isSelf: true },
      ...familyProfiles.map((p) => ({ ...p, isSelf: false }))
    ];

    res.json({ profiles });
  });

  app.post("/api/profiles", requireSession, async (req, res) => {
    const ownerId = req.userId;
    const { name, relationship } = req.body || {};

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "Name is required" });
    }

    try {
      const profile = await store.createProfile(ownerId, {
        name: name.trim(),
        relationship: (relationship || "").trim()
      });
      res.status(201).json({ profile });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });

  app.delete("/api/profiles/:id", requireSession, async (req, res) => {
    const ownerId = req.userId;
    const profileId = req.params.id;

    if (profileId === ownerId) {
      return res.status(400).json({ error: "Cannot delete self profile" });
    }

    const profile = await store.getProfile(profileId);
    if (!profile || profile.ownerId !== ownerId) {
      return res.status(404).json({ error: "Profile not found" });
    }

    await store.deleteProfile(ownerId, profileId);
    res.json({ ok: true });
  });
}
