// main.js
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, clipboard, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");

const PROTOCOL = "anna";

let win;
let tray;
let lastClipboard = "";
let clipboardInterval;

function knowledgeFile() {
  return path.join(app.getPath("userData"), "anna-knowledge.json");
}

function loadKnowledge() {
  try {
    return JSON.parse(fs.readFileSync(knowledgeFile(), "utf-8"));
  } catch {
    return [];
  }
}

function saveKnowledge(entries) {
  fs.writeFileSync(knowledgeFile(), JSON.stringify(entries, null, 2));
}

// ---------------------------------------------------------------------
// anna:// protocol — lets the website "wake up" this app if it's
// already installed and running. See the "Bring Anna to desktop"
// button in the web app's side drawer.
// ---------------------------------------------------------------------

function registerProtocol() {
  if (process.defaultApp) {
    // Running unpackaged (`electron .`) — Windows needs the exact launch
    // command spelled out so double-clicking an anna:// link relaunches
    // this same dev setup correctly.
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
    }
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
}

function findDeepLink(argv) {
  return argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
}

function handleDeepLink(url) {
  if (!url) return;
  // Every anna:// link we currently emit just means "show yourself" —
  // more actions (e.g. anna://ask?text=...) can branch on the path later.
  showWindow();
}

function showWindow() {
  if (!win) return;
  win.webContents.send("anna:show");
}

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().bounds;

  win = new BrowserWindow({
    width,
    height,
    x: 0,
    y: 0,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // 'screen-saver' level keeps it above most other always-on-top windows,
  // including fullscreen apps on most platforms.
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Click-through by default; the renderer flips this off only while the
  // cursor is over the orb or the chat panel (see renderer.js).
  win.setIgnoreMouseEvents(true, { forward: true });

  win.loadFile("index.html");
  win.on("closed", () => {
    win = null;
  });
}

function startClipboardWatch() {
  lastClipboard = clipboard.readText();
  clipboardInterval = setInterval(() => {
    const text = clipboard.readText();
    if (text && text.trim() && text !== lastClipboard) {
      lastClipboard = text;
      const point = screen.getCursorScreenPoint();
      if (win) win.webContents.send("anna:selection", { text, point });
    }
  }, 600);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, "icons", "icon32.png"));
  tray = new Tray(icon);
  const menu = Menu.buildFromTemplate([
    {
      label: "Show / hide orb",
      click: () => {
        if (win) win.webContents.send("anna:toggle-visibility");
      },
    },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ]);
  tray.setToolTip("Anna Companion");
  tray.setContextMenu(menu);
  tray.on("click", () => {
    if (win) win.webContents.send("anna:toggle-visibility");
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();
  startClipboardWatch();
  registerProtocol();

  // Handle the case where the app was launched *by* an anna:// link
  // (i.e. it wasn't already running).
  const launchLink = findDeepLink(process.argv);
  if (launchLink) handleDeepLink(launchLink);
});

// Windows/Linux: only one instance of this app may run at a time. If a
// second anna:// click happens while we're already running, Windows
// launches a second process — we detect that, forward the link to the
// first instance, and quit the new one immediately.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const link = findDeepLink(argv);
    handleDeepLink(link);
  });
}

app.on("window-all-closed", () => {
  clearInterval(clipboardInterval);
  app.quit();
});

ipcMain.handle("anna:get-knowledge", () => loadKnowledge());

ipcMain.handle("anna:save-knowledge", (_event, entry) => {
  const entries = loadKnowledge();
  entries.push(entry);
  saveKnowledge(entries);
  return entries;
});

ipcMain.on("anna:set-ignore-mouse", (_event, ignore) => {
  if (win) win.setIgnoreMouseEvents(ignore, { forward: true });
});
