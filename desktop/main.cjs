const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const APP_ID = 'com.dakulefsky.otzarseforim';
let mainWindow;
let pendingPdfPath = null;
let openingPdf = false;

app.setAppUserModelId(APP_ID);
app.setPath('userData', path.join(app.getPath('appData'), 'OtzarSeforim'));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const pdfPath = argv.find((arg) => /\.pdf$/i.test(arg));
    if (pdfPath) openPdfPath(pdfPath);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    pendingPdfPath = filePath;
    if (mainWindow && mainWindow.webContents.isLoading() === false) openPdfPath(filePath);
  });

  app.whenReady().then(() => {
    createWindow();
    createMenu();
    const startupPdf = process.argv.slice(1).find((arg) => /\.pdf$/i.test(arg));
    if (startupPdf) pendingPdfPath = startupPdf;
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 960,
    minWidth: 980,
    minHeight: 680,
    show: false,
    backgroundColor: '#f6f5f2',
    title: 'Otzar Seforim — אוצר הספרים',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'index.html'));
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (pendingPdfPath) {
      const fileToOpen = pendingPdfPath;
      pendingPdfPath = null;
      openPdfPath(fileToOpen);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

function createMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        { label: 'Open Sefer…', accelerator: 'CmdOrCtrl+O', click: choosePdf },
        { type: 'separator' },
        { role: 'close' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' }, { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Help',
      submenu: [{ label: 'Open project on GitHub', click: () => shell.openExternal('https://github.com/dakulefsky/PDF') }]
    }
  ]));
}

async function choosePdf() {
  if (!mainWindow) return;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open a Sefer',
    properties: ['openFile'],
    filters: [{ name: 'PDF documents', extensions: ['pdf'] }]
  });
  if (result.canceled) return;
  for (const filePath of result.filePaths) await openPdfPath(filePath);
}

async function openPdfPath(filePath) {
  if (!mainWindow || openingPdf || mainWindow.webContents.isLoading()) {
    pendingPdfPath = filePath;
    return;
  }
  openingPdf = true;
  try {
    const data = await fs.readFile(filePath);
    mainWindow.webContents.send('desktop:open-pdf', {
      name: path.basename(filePath),
      bytes: new Uint8Array(data)
    });
  } catch (error) {
    dialog.showErrorBox('Could not open PDF', error.message || String(error));
  } finally {
    openingPdf = false;
  }
}
