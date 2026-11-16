import { afterEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { createTempDir, startTestServer } from "./helpers/testServer.js";

const dirs = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true }))); });

const external = (u) => /^(?:https?:)?\/\//i.test(u.trim());

function references(text) {
  const out = [];
  for (const m of text.matchAll(/\b(?:src|href|action|poster|data)\s*=\s*["']([^"']*)["']/gi)) out.push(m[1]);
  for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) out.push(m[1]);
  for (const m of text.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)/gi)) out.push(m[1]);
  return out;
}

test("the served page, its stylesheet and its scripts load nothing from another origin, and the fonts are served locally", async () => {
  const storageDir = await createTempDir("cheerbud-origins-");
  dirs.push(storageDir);
  const server = await startTestServer({ storageDir });
  try {
    const html = await (await server.request("/")).text();
    const css = await (await server.request("/styles.css")).text();
    const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
    const js = [];
    for (const s of ["/app.js", ...scripts, "/src/charts.js", "/src/trends.js", "/src/login.js", "/src/onboarding.js", "/src/header.js", "/src/insights.js"]) {
      const r = await server.request(s);
      if (r.status === 200) js.push(await r.text());
    }
    for (const [name, text] of [["html", html], ["css", css]]) {
      const bad = references(text).filter(external);
      expect(bad, `${name} references`).toEqual([]);
    }
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(css).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    // Scripts must not make requests to other origins either.
    for (const text of js) expect(text).not.toMatch(/fetch\(\s*["'`]https?:\/\//);

    for (const f of ["plus-jakarta-sans-latin-400-normal", "plus-jakarta-sans-latin-700-normal", "instrument-serif-latin-400-normal", "instrument-serif-latin-400-italic"]) {
      expect(css).toContain(`/fonts/${f}.woff2`);
      const r = await server.request(`/fonts/${f}.woff2`);
      expect(r.status).toBe(200);
      expect((await r.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    }
    expect((await server.request("/fonts/LICENSE-PlusJakartaSans.txt")).status).toBe(200);
  } finally { await server.stop(); }
});
