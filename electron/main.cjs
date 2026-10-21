const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

const { app, BrowserWindow, dialog } = require("electron");

let mainWindow;
let backendServer;
let backendPort;

// Lets developers and smoke tests run the desktop app against a throwaway
// profile instead of ~/Library/Application Support/<app name>.
if (process.env.CHEERBUD_USER_DATA_DIR) {
  app.setPath("userData", path.resolve(process.env.CHEERBUD_USER_DATA_DIR));
}

async function startBackend() {
  const storageDir = path.join(app.getPath("userData"), "storage");
  fs.mkdirSync(storageDir, { recursive: true });

  process.env.CHEERBUD_STORAGE_DIR = storageDir;
  process.env.CHEERBUD_UPLOADS_DIR = path.join(storageDir, "uploads");
  process.env.CHEERBUD_STATE_FILE = path.join(storageDir, "app-state.json");

  const modulePath = path.join(__dirname, "..", "src", "server.js");
  const moduleUrl = pathToFileURL(modulePath).href;

  const { startServer } = await import(moduleUrl);
  const { server, port } = await startServer({
    port: 0,
    maxFallbacks: 0,
    host: "127.0.0.1"
  });

  backendServer = server;
  backendPort = port;
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 980,
    minHeight: 680,
    title: "CheerBud Health",
    backgroundColor: "#090909",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  await mainWindow.loadURL(`http://127.0.0.1:${backendPort}`);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

async function bootstrap() {
  try {
    await startBackend();
    await createMainWindow();
  } catch (error) {
    console.error("Failed to launch CheerBud desktop app:", error);
    dialog.showErrorBox("CheerBud failed to start", error.message);
    app.quit();
  }
}

app.whenReady().then(bootstrap);

app.on("activate", async () => {
  if (BrowserWindow.getAllWindows().length === 0 && backendPort) {
    await createMainWindow();
  }
});

app.on("before-quit", () => {
  if (backendServer) {
    backendServer.close();
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
