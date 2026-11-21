import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createTempDir, startTestServer, setupOwner, login } from "./helpers/testServer.js";
import { createDataStore } from "../src/store/dataStore.js";
import { buildChartModel, renderTrendChart } from "../public/src/charts.js";
import { createFakeDocument } from "./helpers/fakeDom.js";

describe("medications and life events on timeline", () => {
  let tempDir;
  let server;

  beforeEach(async () => {
    tempDir = await createTempDir("cheerbud-events-");
  });

  afterEach(async () => {
    if (server) {
      const s = server;
      server = null;
      await s.stop();
    }
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("stores and lists medications and life events per user", async () => {
    const storageDir = path.join(tempDir, "storage");
    await fs.mkdir(storageDir, { recursive: true });
    const store = createDataStore({ storageDir });
    const user = await store.createUser({ name: "Event User", pinHash: "hash" });

    const med = store.measures.addTimelineEvent(user.id, {
      category: "medication",
      name: "Metformin",
      details: "500mg daily",
      startDate: "2026-01-15",
      endDate: "2026-06-01"
    });

    const illness = store.measures.addTimelineEvent(user.id, {
      category: "event",
      name: "Viral flu",
      details: "3 days high fever",
      startDate: "2026-03-10",
      endDate: "2026-03-14"
    });

    expect(med.id).toBeDefined();
    expect(med.category).toBe("medication");
    expect(illness.category).toBe("event");

    const events = store.measures.listTimelineEvents(user.id);
    expect(events.length).toBe(2);
    expect(events[0].name).toBe("Metformin");
    expect(events[1].name).toBe("Viral flu");

    const deleted = store.measures.deleteTimelineEvent(user.id, med.id);
    expect(deleted).toBe(true);

    const remaining = store.measures.listTimelineEvents(user.id);
    expect(remaining.length).toBe(1);
    expect(remaining[0].name).toBe("Viral flu");

    store.close();
  });

  it("manages timeline events via HTTP API and returns them with series", async () => {
    const storageDir = path.join(tempDir, "server-storage");
    await fs.mkdir(storageDir, { recursive: true });

    server = await startTestServer({ storageDir });
    const owner = await setupOwner(server, { name: "Bob", pin: "1234" });
    const sessionId = await login(server, { userId: owner.id, pin: "1234" });

    // POST /api/timeline-events
    const res1 = await server.request("/api/timeline-events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": sessionId
      },
      body: JSON.stringify({
        category: "medication",
        name: "Atorvastatin",
        details: "20mg nightly",
        startDate: "2026-02-01"
      })
    });
    expect(res1.status).toBe(201);
    const ev1 = (await res1.json()).event;
    expect(ev1.name).toBe("Atorvastatin");

    // GET /api/timeline-events
    const res2 = await server.request("/api/timeline-events", {
      headers: { "x-session-id": sessionId }
    });
    const list = (await res2.json()).events;
    expect(list.length).toBe(1);
    expect(list[0].name).toBe("Atorvastatin");

    // GET /api/measures/:id/series includes events
    const res3 = await server.request("/api/measures/total_cholesterol/series", {
      headers: { "x-session-id": sessionId }
    });
    expect(res3.status).toBe(200);
    const series = await res3.json();
    expect(series.events).toBeDefined();
    expect(series.events.length).toBe(1);
    expect(series.events[0].name).toBe("Atorvastatin");

    // DELETE /api/timeline-events/:id
    const res4 = await server.request(`/api/timeline-events/${ev1.id}`, {
      method: "DELETE",
      headers: { "x-session-id": sessionId }
    });
    expect(res4.status).toBe(200);
  });

  it("draws medications and events on trend chart models and SVG output", () => {
    const doc = createFakeDocument();
    const points = [
      { observedOn: "2026-01-01", value: 220, range: { low: null, high: 200 } },
      { observedOn: "2026-04-01", value: 175, range: { low: null, high: 200 } }
    ];
    const events = [
      {
        id: "ev-1",
        category: "medication",
        name: "Atorvastatin",
        details: "20mg nightly",
        startDate: "2026-02-01",
        endDate: "2026-04-01"
      }
    ];

    const model = buildChartModel(points, undefined, events);
    expect(model.empty).toBe(false);
    expect(model.events.length).toBe(1);
    expect(model.events[0].name).toBe("Atorvastatin");
    expect(model.events[0].width).toBeGreaterThan(0);

    const svg = renderTrendChart(doc, model, { name: "Total Cholesterol", unit: "mg/dL" });
    const eventBands = svg.children.filter((c) => c.attrs.class?.includes("trend-event-band"));
    const eventLines = svg.children.filter((c) => c.attrs.class?.includes("trend-event-line"));
    const eventTags = svg.children.filter((c) => c.attrs.class?.includes("trend-event-tag"));

    expect(eventBands.length).toBe(1);
    expect(eventLines.length).toBe(1);
    expect(eventTags.length).toBe(1);
    expect(eventTags[0].textContent).toContain("Atorvastatin");
  });
});
