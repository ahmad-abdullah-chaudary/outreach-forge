const { app, BrowserWindow, Tray, Menu, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

let mainWindow = null;
let tray = null;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function ensureDesktopEnv() {
  const dataDir = path.join(app.getPath('appData'), 'OutReachForge');
  fs.mkdirSync(dataDir, { recursive: true });

  const secretsPath = path.join(dataDir, 'desktop-secrets.json');
  let secrets = null;
  if (fs.existsSync(secretsPath)) {
    try { secrets = JSON.parse(fs.readFileSync(secretsPath, 'utf8')); } catch { secrets = null; }
  }
  if (!secrets || !secrets.JWT_SECRET || !secrets.ENCRYPTION_KEY) {
    secrets = {
      JWT_SECRET: crypto.randomBytes(32).toString('hex'),
      ENCRYPTION_KEY: crypto.randomBytes(16).toString('hex')
    };
    fs.writeFileSync(secretsPath, JSON.stringify(secrets, null, 2), 'utf8');
  }

  const dbPath = path.join(dataDir, 'outreachforge.db');
  process.env.OUTREACHFORGE_DESKTOP = '1';
  process.env.NODE_ENV = 'production';
  process.env.PORT = process.env.PORT || '5555';
  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.JWT_SECRET = secrets.JWT_SECRET;
  process.env.ENCRYPTION_KEY = secrets.ENCRYPTION_KEY;
  process.env.APP_URL = `http://localhost:${process.env.PORT}`;
}

function createWindow() {
  const port = process.env.PORT || '5555';
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'OutReachForge',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadURL(`http://localhost:${port}`);

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  // Minimal 16x16 blue PNG fallback for tray
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWElEQVR42mNgGGjACMR/gfg/EWOgPxCPhmEQzAnExBpgDsQMDHgNuA/Ej9AxAw4DmBnwa2BkYGBgYuBgYGAwB+L/aG4k4gA2IP4PxP+xy6FjZgYGBgYGABW/Dx7h6j4TAAAAAElFTkSuQmCC';
  const icon = nativeImage.createFromDataURL(`data:image/png;base64,${pngBase64}`);
  tray = new Tray(icon);
  tray.setToolTip('OutReachForge — Running in background');
  const menu = Menu.buildFromTemplate([
    { label: 'Open OutReachForge', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { isQuitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  try {
    ensureDesktopEnv();
    const { startServer } = require('../backend/server');
    await startServer();
    createWindow();
    createTray();
  } catch (err) {
    dialog.showErrorBox('OutReachForge Startup Error', err?.stack || err?.message || String(err));
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});
