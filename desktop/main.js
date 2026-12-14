"use strict";

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  shell,
  Notification,
  screen
} = require("electron");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { startLocalServer } = require("./local-server");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const DATA_FILE = path.join(PROJECT_ROOT, "dados.json");
const ENVIADOR_DIR = path.join(PROJECT_ROOT, "enviador");
const ICON_PNG_PATH = path.join(__dirname, "assets", "icon.png");

app.setName("Meu Dia");
app.setAppUserModelId("com.murilo.meudia");

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
  return;
}

let mainWindow = null;
let tray = null;
let serverHandle = null;
let serverOrigin = "";
let isQuitting = false;
let hasShownTrayNotice = false;
let enviadorProcess = null;
let reminderTimer = null;
let reminderInitialTimer = null;
const notifiedAgendaKeys = new Set();

function getUserDataFile(name) {
  return path.join(app.getPath("userData"), name);
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (_) {
    return fallback;
  }
}

function writeJsonSafe(filePath, data) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
  } catch (_) {
    // ignore
  }
}

function loadPrefs() {
  const raw = readJsonSafe(getUserDataFile("desktop-prefs.json"), {});
  return {
    minimizeToTray: raw.minimizeToTray !== false
  };
}

function savePrefs(prefs) {
  writeJsonSafe(getUserDataFile("desktop-prefs.json"), prefs);
}

let prefs = loadPrefs();

function isWithinAnyDisplay(bounds) {
  if (!bounds || typeof bounds.x !== "number" || typeof bounds.y !== "number") return false;
  const displays = screen.getAllDisplays();
  return displays.some((d) => {
    const area = d.workArea;
    return (
      bounds.x < area.x + area.width - 80 &&
      bounds.x + bounds.width > area.x + 80 &&
      bounds.y < area.y + area.height - 60 &&
      bounds.y + bounds.height > area.y + 20
    );
  });
}

function loadWindowState() {
  const defaults = { width: 1280, height: 820, maximized: false };
  const saved = readJsonSafe(getUserDataFile("window-state.json"), defaults);
  const state = {
    width: Math.max(960, Number(saved.width) || defaults.width),
    height: Math.max(640, Number(saved.height) || defaults.height),
    maximized: Boolean(saved.maximized)
  };
  if (isWithinAnyDisplay({ x: saved.x, y: saved.y, width: state.width, height: state.height })) {
    state.x = saved.x;
    state.y = saved.y;
  }
  return state;
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const maximized = mainWindow.isMaximized();
  const bounds = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
  writeJsonSafe(getUserDataFile("window-state.json"), {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    maximized
  });
}

function showAndFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
}

function triggerQuickCapture() {
  showAndFocusWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.webContents.isLoadingMainFrame()) {
    mainWindow.webContents.once("did-finish-load", () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("desktop:open-quick-capture");
      }
    });
  } else {
    mainWindow.webContents.send("desktop:open-quick-capture");
  }
}

function hasEnviadorInstalled() {
  return (
    fs.existsSync(path.join(ENVIADOR_DIR, "server.js")) &&
    fs.existsSync(path.join(ENVIADOR_DIR, "node_modules"))
  );
}

function isEnviadorRunning() {
  return Boolean(enviadorProcess && enviadorProcess.exitCode === null && !enviadorProcess.killed);
}

function toggleEnviador() {
  if (isEnviadorRunning()) {
    try {
      enviadorProcess.kill();
    } catch (_) {
      // ignore
    }
    enviadorProcess = null;
    rebuildTrayMenu();
    return;
  }

  if (!hasEnviadorInstalled()) return;

  try {
    enviadorProcess = spawn("node", ["server.js"], {
      cwd: ENVIADOR_DIR,
      windowsHide: true,
      stdio: "ignore"
    });
    enviadorProcess.on("exit", () => {
      enviadorProcess = null;
      rebuildTrayMenu();
    });
    enviadorProcess.on("error", () => {
      enviadorProcess = null;
      rebuildTrayMenu();
    });
    rebuildTrayMenu();
  } catch (_) {
    enviadorProcess = null;
  }
}

function getAutoStartEnabled() {
  try {
    const info = app.getLoginItemSettings({
      path: process.execPath,
      args: [__dirname]
    });
    return Boolean(info && info.openAtLogin);
  } catch (_) {
    return false;
  }
}

function setAutoStartEnabled(enabled) {
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args: [__dirname]
    });
  } catch (_) {
    // ignore
  }
}

function showDesktopNotification(title, body) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title,
      body,
      icon: ICON_PNG_PATH
    });
    n.on("click", () => showAndFocusWindow());
    n.show();
  } catch (_) {
    // ignore
  }
}

function rebuildTrayMenu() {
  if (!tray || tray.isDestroyed()) return;

  const template = [
    {
      label: "Abrir Meu Dia",
      click: () => showAndFocusWindow()
    },
    {
      label: "Captura Rápida (Ctrl+Alt+M)",
      click: () => triggerQuickCapture()
    },
    { type: "separator" }
  ];

  if (hasEnviadorInstalled()) {
    const running = isEnviadorRunning();
    template.push({
      label: running ? "Parar Robô Enviador (porta 3848)" : "Iniciar Robô Enviador (porta 3848)",
      click: () => toggleEnviador()
    });
  }

  template.push(
    {
      label: "Iniciar com o Windows",
      type: "checkbox",
      checked: getAutoStartEnabled(),
      click: (menuItem) => {
        setAutoStartEnabled(menuItem.checked);
        rebuildTrayMenu();
      }
    },
    {
      label: "Minimizar para a bandeja ao fechar",
      type: "checkbox",
      checked: prefs.minimizeToTray,
      click: (menuItem) => {
        prefs.minimizeToTray = Boolean(menuItem.checked);
        savePrefs(prefs);
        rebuildTrayMenu();
      }
    },
    { type: "separator" },
    {
      label: "Abrir pasta do projeto",
      click: () => {
        shell.openPath(PROJECT_ROOT);
      }
    },
    {
      label: "Sair do Meu Dia",
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  );

  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  let icon = nativeImage.createFromPath(ICON_PNG_PATH);
  if (!icon.isEmpty()) {
    icon = icon.resize({ width: 16, height: 16 });
  }
  tray = new Tray(icon);
  tray.setToolTip("Meu Dia — Assistente Diário");
  tray.on("click", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
      mainWindow.hide();
    } else {
      showAndFocusWindow();
    }
  });
  tray.on("double-click", () => showAndFocusWindow());
  rebuildTrayMenu();
}

function isAllowedAppUrl(targetUrl) {
  if (!targetUrl || !serverOrigin) return false;
  try {
    const parsed = new URL(targetUrl);
    return (
      parsed.origin === serverOrigin ||
      parsed.origin === `http://localhost:${serverHandle.port}` ||
      parsed.origin === `http://127.0.0.1:${serverHandle.port}`
    );
  } catch (_) {
    return false;
  }
}

function createMainWindow() {
  const winState = loadWindowState();

  mainWindow = new BrowserWindow({
    width: winState.width,
    height: winState.height,
    x: winState.x,
    y: winState.y,
    minWidth: 960,
    minHeight: 640,
    title: "Meu Dia — Assistente Diário",
    icon: ICON_PNG_PATH,
    backgroundColor: "#0b0d13",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (winState.maximized) {
    mainWindow.maximize();
  }

  mainWindow.once("ready-to-show", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
  });

  mainWindow.on("resize", saveWindowState);
  mainWindow.on("move", saveWindowState);
  mainWindow.on("maximize", saveWindowState);
  mainWindow.on("unmaximize", saveWindowState);

  mainWindow.on("close", (e) => {
    saveWindowState();
    if (!isQuitting && prefs.minimizeToTray) {
      e.preventDefault();
      mainWindow.hide();
      if (!hasShownTrayNotice) {
        hasShownTrayNotice = true;
        showDesktopNotification(
          "Meu Dia continua em segundo plano",
          "O app foi minimizado para a bandeja do Windows. Use Ctrl+Alt+M para abrir a Captura Rápida."
        );
      }
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (e, targetUrl) => {
    if (!isAllowedAppUrl(targetUrl)) {
      e.preventDefault();
      if (/^https?:\/\//i.test(targetUrl)) {
        shell.openExternal(targetUrl);
      }
    }
  });

  mainWindow.loadURL(serverHandle.url);
}

function formatDateLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatTimeLocal(d) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function checkAgendaReminders() {
  if (!fs.existsSync(DATA_FILE)) return;
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch (_) {
    return;
  }

  const agenda = Array.isArray(data?.agenda) ? data.agenda : [];
  if (!agenda.length) return;

  const now = new Date();
  const plus5 = new Date(now.getTime() + 5 * 60000);
  const todayIso = formatDateLocal(now);
  const nowHm = formatTimeLocal(now);
  const plus5Iso = formatDateLocal(plus5);
  const plus5Hm = formatTimeLocal(plus5);

  for (const item of agenda) {
    if (!item || item.concluido || !item.horaInicio || !item.data) continue;

    if (item.data === todayIso && item.horaInicio === nowHm) {
      const key = `${item.id || item.titulo}|${item.data}|agora`;
      if (!notifiedAgendaKeys.has(key)) {
        notifiedAgendaKeys.add(key);
        const localStr = item.local ? ` (${item.local})` : "";
        showDesktopNotification("Meu Dia · Agora", `${item.horaInicio} — ${item.titulo}${localStr}`);
      }
    } else if (item.data === plus5Iso && item.horaInicio === plus5Hm) {
      const key = `${item.id || item.titulo}|${item.data}|em5m`;
      if (!notifiedAgendaKeys.has(key)) {
        notifiedAgendaKeys.add(key);
        const localStr = item.local ? ` (${item.local})` : "";
        showDesktopNotification("Meu Dia · Em 5 minutos", `${item.horaInicio} — ${item.titulo}${localStr}`);
      }
    }
  }
}

app.on("second-instance", () => {
  showAndFocusWindow();
});

app.whenReady().then(async () => {
  try {
    serverHandle = await startLocalServer({ rootDir: PROJECT_ROOT, preferredPort: 3847 });
    serverOrigin = new URL(serverHandle.url).origin;
  } catch (err) {
    console.error("Erro ao iniciar servidor local do Meu Dia:", err);
    app.quit();
    return;
  }

  createMainWindow();
  createTray();

  try {
    globalShortcut.register("CommandOrControl+Alt+M", () => {
      triggerQuickCapture();
    });
  } catch (_) {
    // ignore shortcut conflict
  }

  reminderInitialTimer = setTimeout(checkAgendaReminders, 5000);
  reminderTimer = setInterval(checkAgendaReminders, 60000);
});

app.on("window-all-closed", () => {
  if (!prefs.minimizeToTray || isQuitting) {
    app.quit();
  }
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (reminderInitialTimer) clearTimeout(reminderInitialTimer);
  if (reminderTimer) clearInterval(reminderTimer);
});

app.on("before-quit", () => {
  isQuitting = true;
  if (isEnviadorRunning()) {
    try {
      enviadorProcess.kill();
    } catch (_) {
      // ignore
    }
    enviadorProcess = null;
  }
  if (serverHandle && typeof serverHandle.close === "function") {
    serverHandle.close().catch(() => {});
  }
});
