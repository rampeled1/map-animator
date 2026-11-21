const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const APP_ORIGIN = 'app://localhost';
const DIST_DIR = path.resolve(__dirname, '../dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8',
};

const ALLOWED_EXTENSIONS = new Set([
  'mapanim',
  'gpx',
  'kml',
  'kmz',
  'igc',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'glb',
  'mp4',
  'webm',
]);

// Must be called synchronously before app.whenReady()
// Minimal privileges: standard (URL/History API), secure (IndexedDB/WebCrypto/CompressionStream), supportFetchAPI (fetch)
// corsEnabled and stream are intentionally omitted (not required by Map Animator).
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
    },
  },
]);

function getDevServerUrl() {
  if (app.isPackaged) return null;
  const raw = process.env.VITE_DEV_SERVER_URL;
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function isAllowedExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    if (request.url.includes('..')) {
      return new Response('Forbidden', { status: 403 });
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(request.url);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    if (parsedUrl.protocol !== 'app:' || parsedUrl.hostname !== 'localhost') {
      return new Response('Forbidden', { status: 403 });
    }

    let reqPath;
    try {
      reqPath = decodeURIComponent(parsedUrl.pathname || '/');
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
    if (reqPath.includes('..') || reqPath.includes('\\')) {
      return new Response('Forbidden', { status: 403 });
    }
    if (reqPath === '/') {
      reqPath = '/index.html';
    }

    const relativePath = reqPath.replace(/^\/+/, '');
    const resolvedPath = path.resolve(DIST_DIR, relativePath);

    // Strict path traversal guard: must remain inside DIST_DIR
    if (resolvedPath !== DIST_DIR && !resolvedPath.startsWith(DIST_DIR + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }

    const exists = fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile();
    if (!exists) {
      return new Response('Not Found', { status: 404 });
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fsp.readFile(resolvedPath);

    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}

function applyProductionCsp() {
  const csp = [
    "default-src 'self' app:",
    "script-src 'self' app:",
    "style-src 'self' 'unsafe-inline' app:",
    "img-src 'self' app: data: blob: https:",
    "connect-src 'self' app: https:",
    "worker-src 'self' app: blob:",
    "font-src 'self' app: data:",
    "media-src 'self' app: blob: https:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.url.startsWith(APP_ORIGIN)) {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [csp],
        },
      });
    } else {
      callback({ responseHeaders: details.responseHeaders });
    }
  });
}

function registerIpcHandlers(getMainWindow) {
  ipcMain.handle('desktop:getAppInfo', () => ({
    isDesktop: true,
    appName: app.getName(),
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    nodeVersion: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    userDataPath: app.getPath('userData'),
    sessionDataPath: app.getPath('sessionData'),
    origin: APP_ORIGIN,
  }));

  ipcMain.handle('desktop:openExternal', async (_event, url) => {
    if (!isAllowedExternalUrl(url)) {
      throw new Error('Blocked external URL: only HTTPS URLs are permitted.');
    }
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('desktop:showOpenDialog', async (_event, options = {}) => {
    const win = getMainWindow();
    const filters = Array.isArray(options.filters)
      ? options.filters
          .filter((f) => f && typeof f.name === 'string' && Array.isArray(f.extensions))
          .map((f) => ({
            name: f.name,
            extensions: f.extensions.filter((ext) => ALLOWED_EXTENSIONS.has(String(ext).toLowerCase())),
          }))
          .filter((f) => f.extensions.length > 0)
      : [{ name: 'Map Animator Files', extensions: ['mapanim', 'gpx', 'kml', 'kmz', 'igc'] }];

    const result = await dialog.showOpenDialog(win, {
      title: typeof options.title === 'string' ? options.title : 'Open File',
      properties: options.multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      filters,
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, files: [] };
    }

    const files = [];
    for (const filePath of result.filePaths) {
      const canonical = path.resolve(filePath);
      const data = await fsp.readFile(canonical);
      files.push({
        name: path.basename(canonical),
        bytes: new Uint8Array(data),
      });
    }

    return { canceled: false, files };
  });

  ipcMain.handle('desktop:showSaveDialog', async (_event, options = {}) => {
    const win = getMainWindow();
    const defaultName =
      typeof options.defaultName === 'string' && options.defaultName.trim()
        ? path.basename(options.defaultName.trim())
        : 'export.mapanim';

    const ext = path.extname(defaultName).replace('.', '').toLowerCase();
    const filters =
      ext && ALLOWED_EXTENSIONS.has(ext)
        ? [{ name: `${ext.toUpperCase()} File`, extensions: [ext] }]
        : [{ name: 'Map Animator Project', extensions: ['mapanim'] }];

    const result = await dialog.showSaveDialog(win, {
      title: typeof options.title === 'string' ? options.title : 'Save File',
      defaultPath: path.join(app.getPath('downloads'), defaultName),
      filters,
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    if (!(options.bytes instanceof Uint8Array || Buffer.isBuffer(options.bytes))) {
      throw new Error('Invalid binary payload for save dialog.');
    }

    const canonical = path.resolve(result.filePath);
    await fsp.writeFile(canonical, Buffer.from(options.bytes));
    return { canceled: false, savedName: path.basename(canonical) };
  });

  ipcMain.handle('desktop:setExportActive', (_event, active) => {
    exportInProgress = Boolean(active);
    return exportInProgress;
  });
}

let mainWindow = null;
let exportInProgress = false;

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [isMac ? { role: 'close' } : { role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, ...(isMac ? [{ role: 'zoom' }, { role: 'front' }] : [{ role: 'close' }])],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  const devUrl = getDevServerUrl();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#0b0c0e',
    title: 'Map Animator',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedPrefix = devUrl ? new URL(devUrl).origin : APP_ORIGIN;
    if (!targetUrl.startsWith(allowedPrefix)) {
      event.preventDefault();
      if (isAllowedExternalUrl(targetUrl)) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadURL(`${APP_ORIGIN}/index.html`);
  }

  mainWindow.on('close', (event) => {
    if (!exportInProgress) return;
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Cancel Export & Close', 'Keep Exporting'],
      defaultId: 1,
      cancelId: 1,
      title: 'Video Export in Progress',
      message: 'A video export is currently running. Closing Map Animator now will cancel the export.',
    });
    if (choice === 1) {
      event.preventDefault();
    } else {
      exportInProgress = false;
    }
  });

  mainWindow.on('closed', () => {
    exportInProgress = false;
    mainWindow = null;
  });
}

const gotSingleInstanceLock = process.env.MAP_ANIMATOR_ALLOW_MULTI_INSTANCE
  ? true
  : app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    buildAppMenu();
    registerAppProtocol();

    if (!getDevServerUrl()) {
      applyProductionCsp();
    }

    // Handle <a download> blobs cleanly via native Save dialog or Downloads
    session.defaultSession.on('will-download', (_event, item) => {
      if (process.env.MAP_ANIMATOR_AUTO_DOWNLOAD_DIR) {
        const target = path.join(
          path.resolve(process.env.MAP_ANIMATOR_AUTO_DOWNLOAD_DIR),
          path.basename(item.getFilename())
        );
        item.setSavePath(target);
      } else {
        item.setSaveDialogOptions({
          title: 'Save Exported File',
          defaultPath: path.join(app.getPath('downloads'), path.basename(item.getFilename())),
        });
      }
    });

    registerIpcHandlers(() => mainWindow);
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
