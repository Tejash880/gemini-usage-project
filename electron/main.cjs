const { app, BrowserWindow, Menu, Tray, nativeImage, shell, dialog, screen } = require("electron");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

let mainWindow = null;
let tray = null;
let serverProc = null;
let serverPort = null;
let isQuitting = false;
let minimizeToTray = false;

const LOADING_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>EdgeLog — Starting</title>
  <style>
    body {
      margin: 0;
      height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      background: #0B0E14;
      color: #E2E8F0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .badge {
      width: 64px;
      height: 64px;
      border-radius: 16px;
      background: #131926;
      border: 1px solid #1E293B;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 18px;
    }
    .spinner {
      width: 24px;
      height: 24px;
      border: 3px solid #1E293B;
      border-top-color: #4F8CFF;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
      margin-top: 14px;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    h1 { font-size: 20px; font-weight: 600; margin: 0 0 6px; letter-spacing: -0.02em; }
    p { font-size: 13px; color: #94A3B8; margin: 0; }
  </style>
</head>
<body>
  <div class="badge">
    <svg width="36" height="36" viewBox="0 0 512 512" fill="none">
      <path d="M96 340 L204 232 L288 296 L416 148" stroke="#4F8CFF" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="416" cy="148" r="28" fill="#22C58B"/>
    </svg>
  </div>
  <h1>EdgeLog</h1>
  <p>Starting local trading journal server...</p>
  <div class="spinner"></div>
</body>
</html>`;

function logLine(message) {
  try {
    const logPath = path.join(app.getPath("userData"), "edgelog-desktop.log");
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`);
  } catch {
    // Ignore logging errors
  }
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function isPortAvailable(port) {
  const checkHost = (host) =>
    new Promise((resolve) => {
      const srv = net.createServer();
      srv.once("error", () => resolve(false));
      srv.once("listening", () => srv.close(() => resolve(true)));
      srv.listen(port, host);
    });
  return Promise.all([checkHost("127.0.0.1"), checkHost("::1")]).then(([a, b]) => a && b);
}

async function resolvePort() {
  if (await isPortAvailable(3000)) return 3000;
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "::", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 3210;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(port, timeoutMs = 40_000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (Date.now() > deadline) {
        reject(new Error(`EdgeLog server did not respond on port ${port} within ${timeoutMs}ms`));
        return;
      }
      const req = http.get(
        { hostname: "127.0.0.1", port, path: "/login", timeout: 1500 },
        (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            resolve();
          } else {
            setTimeout(poll, 250);
          }
        }
      );
      req.on("error", () => setTimeout(poll, 250));
      req.on("timeout", () => req.destroy());
    };
    poll();
  });
}

function getStandaloneDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "app-server");
  }
  const staged = path.join(__dirname, "..", "desktop-dist", "app-server");
  if (fs.existsSync(path.join(staged, "server.js"))) return staged;
  return path.join(__dirname, "..", ".next", "standalone");
}

function stopServer() {
  if (!serverProc || serverProc.killed) return;
  const pid = serverProc.pid;
  serverProc = null;
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore" });
    } else {
      process.kill(pid, "SIGTERM");
    }
  } catch {
    // Process may have already exited
  }
}

async function startServer() {
  const standaloneDir = getStandaloneDir();
  const serverEntry = path.join(standaloneDir, "server.js");
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Missing Next.js standalone server at ${serverEntry}. Run "npm run desktop:build" first.`);
  }

  const fileEnv = {
    ...parseEnvFile(path.join(standaloneDir, ".env")),
    ...parseEnvFile(path.join(standaloneDir, ".env.local")),
    ...parseEnvFile(path.join(__dirname, "..", ".env.local")),
  };

  const port = await resolvePort();
  const childEnv = {
    ...process.env,
    ...fileEnv,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    HOSTNAME: "::",
    PORT: String(port),
    NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
  };

  logLine(`Starting standalone server from ${serverEntry} on port ${port}`);
  serverProc = spawn(process.execPath, [serverEntry], {
    cwd: standaloneDir,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  serverProc.stdout.on("data", (chunk) => logLine(`[server] ${String(chunk).trimEnd()}`));
  serverProc.stderr.on("data", (chunk) => logLine(`[server:err] ${String(chunk).trimEnd()}`));
  serverProc.on("exit", (code) => {
    logLine(`Server exited with code ${code}`);
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showErrorBox("EdgeLog Server Stopped", `The local server stopped unexpectedly (code ${code ?? "unknown"}).`);
    }
  });

  await waitForServer(port);
  return port;
}

function loadWindowState() {
  const statePath = path.join(app.getPath("userData"), "window-state.json");
  try {
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
      if (parsed && typeof parsed.width === "number" && typeof parsed.height === "number") {
        return parsed;
      }
    }
  } catch {
    // Fall back to defaults
  }
  return { width: 1360, height: 860, isMaximized: false };
}

function saveWindowState(win) {
  if (!win || win.isDestroyed() || win.isMinimized()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    if (bounds.width < 400 || bounds.height < 300 || bounds.x <= -10000 || bounds.y <= -10000) return;
    const statePath = path.join(app.getPath("userData"), "window-state.json");
    fs.writeFileSync(
      statePath,
      JSON.stringify({ width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y, isMaximized })
    );
  } catch {
    // Ignore persistence errors
  }
}

function isPointVisibleOnAnyDisplay(x, y) {
  try {
    const displays = screen.getAllDisplays();
    return displays.some((d) => {
      const a = d.workArea;
      return x >= a.x - 100 && x < a.x + a.width - 100 && y >= a.y - 40 && y < a.y + a.height - 80;
    });
  } catch {
    return false;
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, "icon.ico");
  const savedState = loadWindowState();
  const hasValidPos =
    typeof savedState.x === "number" &&
    typeof savedState.y === "number" &&
    isPointVisibleOnAnyDisplay(savedState.x, savedState.y);
  mainWindow = new BrowserWindow({
    width: Math.max(1024, savedState.width || 1360),
    height: Math.max(680, savedState.height || 860),
    x: hasValidPos ? savedState.x : undefined,
    y: hasValidPos ? savedState.y : undefined,
    show: true,
    minWidth: 1024,
    minHeight: 680,
    title: "EdgeLog",
    backgroundColor: "#0B0E14",
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (savedState.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.on("close", (e) => {
    saveWindowState(mainWindow);
    if (minimizeToTray && !isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.webContents.on("context-menu", (_event, params) => {
    const menu = Menu.buildFromTemplate([
      { label: "Back", enabled: mainWindow.webContents.canGoBack(), click: () => mainWindow.webContents.goBack() },
      { label: "Forward", enabled: mainWindow.webContents.canGoForward(), click: () => mainWindow.webContents.goForward() },
      { label: "Reload", click: () => mainWindow.webContents.reload() },
      { type: "separator" },
      ...(params.isEditable
        ? [
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
            { role: "selectAll" },
          ]
        : [
            { role: "copy", enabled: Boolean(params.selectionText) },
            { role: "selectAll" },
          ]),
    ]);
    menu.popup({ window: mainWindow });
  });

  mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(LOADING_HTML)}`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://localhost:") || url.startsWith("http://127.0.0.1:")) {
      return { action: "allow" };
    }
    void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  return mainWindow;
}

function createTray() {
  try {
    const iconPath = path.join(__dirname, "icon.ico");
    const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
    tray = new Tray(icon);
    tray.setToolTip("EdgeLog — Trading Journal");
    const showAndNavigate = (route) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (route && serverPort) {
        void mainWindow.loadURL(`http://localhost:${serverPort}${route}`);
      }
    };
    const refreshTrayMenu = () => {
      if (!tray) return;
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: "Open EdgeLog", click: () => showAndNavigate("") },
          { label: "Log New Trade", click: () => showAndNavigate("/trades/new") },
          { label: "Brokers & MT5 Sync", click: () => showAndNavigate("/connections") },
          { type: "separator" },
          {
            label: "Minimize to Tray on Close",
            type: "checkbox",
            checked: minimizeToTray,
            click: (item) => {
              minimizeToTray = Boolean(item.checked);
              refreshTrayMenu();
            },
          },
          { type: "separator" },
          {
            label: "Quit EdgeLog",
            click: () => {
              isQuitting = true;
              app.quit();
            },
          },
        ])
      );
    };
    refreshTrayMenu();
    tray.on("double-click", () => showAndNavigate(""));
  } catch (err) {
    logLine(`Tray setup skipped: ${String(err)}`);
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      const win = createWindow();
      if (serverPort) {
        void win.loadURL(`http://localhost:${serverPort}`);
      }
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    const win = createWindow();
    createTray();
    try {
      const port = await startServer();
      serverPort = port;
      if (!win.isDestroyed()) {
        await win.loadURL(`http://localhost:${port}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logLine(`Startup failed: ${message}`);
      dialog.showErrorBox("EdgeLog Failed to Start", message);
      stopServer();
      app.quit();
    }
  });

  app.on("before-quit", () => {
    isQuitting = true;
    if (tray) {
      tray.destroy();
      tray = null;
    }
    stopServer();
  });

  app.on("window-all-closed", () => {
    if (minimizeToTray && !isQuitting) return;
    isQuitting = true;
    stopServer();
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
