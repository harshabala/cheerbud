import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Users/harshabalakrishnan/.codeium/windsurf/ws-browser/chromium-1169/chrome-mac/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Chromium.app/Contents/MacOS/Chromium"
].filter(Boolean);

const CHROME_PATH = CANDIDATES.find((p) => existsSync(p));

if (!CHROME_PATH) {
  console.error("No compatible browser found in CANDIDATES");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 15000, interval = 200, label = "condition" } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}: ${last}`);
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else ok(msg.result);
      }
    };
  }
  open() {
    return new Promise((ok, reject) => {
      this.ws.onopen = ok;
      this.ws.onerror = reject;
    });
  }
  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((ok, reject) => this.pending.set(id, { resolve: ok, reject }));
  }
  close() {
    this.ws.close();
  }
}

async function main() {
  const tempDir = await mkdtemp(path.join(tmpdir(), "cheerbud-screenshots-"));
  console.log("Seeding demo in", tempDir);

  const seed = spawn("node", ["scripts/seed-synthetic-demo.js", tempDir], {
    cwd: repoRoot,
    stdio: "inherit"
  });
  await new Promise((res, rej) => {
    seed.on("exit", (code) => code === 0 ? res() : rej(new Error(`Seed failed code ${code}`)));
  });

  const serverPort = 59123;
  const cdpPort = 59124;

  console.log(`Starting server on port ${serverPort}...`);
  const server = spawn("node", ["src/server.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(serverPort),
      CHEERBUD_STORAGE_DIR: tempDir,
      CHEERBUD_PEPPER: "dev-pepper-change-in-production-32chars!"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  server.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));

  await waitFor(async () => {
    const res = await fetch(`http://127.0.0.1:${serverPort}/api/health`).catch(() => null);
    return res && res.ok;
  }, { label: "server ready" });

  console.log("Launching Chrome...");
  const chromeProfile = await mkdtemp(path.join(tmpdir(), "chrome-profile-"));
  const browser = spawn(CHROME_PATH, [
    "--headless=new",
    `--user-data-dir=${chromeProfile}`,
    `--remote-debugging-port=${cdpPort}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1280,1000",
    "about:blank"
  ], { stdio: "ignore" });

  try {
    const version = await waitFor(async () => {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`).catch(() => null);
      return res ? res.json() : null;
    }, { label: "browser CDP" });

    const cdp = new Cdp(version.webSocketDebuggerUrl);
    await cdp.open();

    const { targetId } = await cdp.send("Target.createTarget", { url: `http://127.0.0.1:${serverPort}` });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);

    console.log("Navigating to app...");
    await sleep(1500);

    // Perform login in browser
    console.log("Logging into Synthetic Demo...");
    const loginResult = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        const usersRes = await fetch('/api/auth/users');
        const usersData = await usersRes.json();
        const user = usersData.users[0];
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: user.id, pin: '1234' })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        window.handleLoginSuccess(data);
        return data.name;
      })()`,
      awaitPromise: true,
      returnByValue: true
    }, sessionId);

    console.log("Logged in as:", loginResult.result?.value);
    await sleep(2500);

    // Wait for dashboard elements
    await waitFor(async () => {
      const evalRes = await cdp.send("Runtime.evaluate", {
        expression: `Boolean(document.getElementById('metricCards') && document.querySelector('.report-item'))`,
        returnByValue: true
      }, sessionId);
      return evalRes.result?.value === true;
    }, { label: "dashboard render" });

    // Open first report's extracted readings details
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const details = document.querySelector('.report-readings');
        if (details) details.open = true;
      })()`,
      returnByValue: true
    }, sessionId);

    await sleep(1000);

    // Capture dashboard screenshot
    console.log("Capturing dashboard screenshot...");
    const dashboardSnap = await cdp.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false
    }, sessionId);

    const dashboardPath = path.join(repoRoot, "docs/screenshots/dashboard.png");
    await writeFile(dashboardPath, Buffer.from(dashboardSnap.data, "base64"));
    console.log("Saved", dashboardPath);

    // Now navigate or scroll to Trends section and select a measure
    console.log("Switching to trends view...");
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const picker = document.getElementById('measurePicker');
        if (picker && picker.options.length > 1) {
          picker.selectedIndex = 1;
          picker.dispatchEvent(new Event('change'));
        }
        const trendsPanel = document.getElementById('trendSection') || document.getElementById('trendDetail')?.parentElement || document.getElementById('changesBody')?.parentElement;
        if (trendsPanel) trendsPanel.scrollIntoView({ behavior: 'instant', block: 'start' });
      })()`,
      returnByValue: true
    }, sessionId);

    await sleep(1500);

    // Capture trends screenshot
    console.log("Capturing trends screenshot...");
    const trendsSnap = await cdp.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false
    }, sessionId);

    const trendsPath = path.join(repoRoot, "docs/screenshots/trends.png");
    await writeFile(trendsPath, Buffer.from(trendsSnap.data, "base64"));
    console.log("Saved", trendsPath);

    cdp.close();
  } finally {
    browser.kill();
    await new Promise((r) => browser.on("exit", r)).catch(() => {});
    server.kill();
    await new Promise((r) => server.on("exit", r)).catch(() => {});
    await sleep(500);
    for (let i = 0; i < 5; i++) {
      try {
        await rm(chromeProfile, { recursive: true, force: true });
        break;
      } catch {
        await sleep(300);
      }
    }
    for (let i = 0; i < 5; i++) {
      try {
        await rm(tempDir, { recursive: true, force: true });
        break;
      } catch {
        await sleep(300);
      }
    }
  }

  console.log("Screenshot capture complete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
