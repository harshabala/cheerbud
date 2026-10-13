const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

const { app, BrowserWindow, dialog, session, shell } = require("electron");

let mainWindow;
let backendServer;
let backendPort;

async function startBackend() {
  const storageDir = path.join(app.getPath("userData"), "storage");
  fs.mkdirSync(storageDir, { recursive: true });

  process.env.CHEERBUD_STORAGE_DIR = storageDir;
  process.env.CHEERBUD_UPLOADS_DIR = path.join(storageDir, "uploads");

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
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false
    }
  });

  const appOrigin = `http://127.0.0.1:${backendPort}`;

  // The UI never needs to open windows or leave the local origin: block both, and hand real
  // https links to the system browser instead of rendering them inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${appOrigin}/`) && url !== appOrigin) event.preventDefault();
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());

  await mainWindow.loadURL(`http://127.0.0.1:${backendPort}`);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// Deny every permission prompt (camera, microphone, geolocation, notifications...); the app uses none.
function lockDownSession() {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

async function bootstrap() {
  try {
    lockDownSession();
    await startBackend();
    await createMainWindow();
  } catch (error) {
    console.error("Failed to launch CheerBud desktop app:", error);
    dialog.showErrorBox("CheerBud failed to start", error.message);
    app.quit();
  }
}

// One instance only: two processes sharing one state file would fight over its lock.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(bootstrap);
}

app.on("activate", async () => {
  if (BrowserWindow.getAllWindows().length === 0 && backendPort) {
    await createMainWindow();
  }
});

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => event.preventDefault());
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
