const { app, BrowserWindow, Menu, dialog, shell, session, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { autoUpdater } = require('electron-updater');

const APP_ID = 'com.dakulefsky.otzarseforim';
const ASSET_SERVER_PORT = 49173;
let mainWindow;
let pendingPdfPath = null;
let openingPdf = false;
let openingPdfPath = null;
let readerReadyHandler = null;
let assetServer;
let assetServerPort;
const legacyPersistenceSmokeTest = process.argv.includes('--smoke-test-persist-legacy');
const persistenceSmokeTest = process.argv.includes('--smoke-test-persist') || legacyPersistenceSmokeTest;
const fileOpenSmokeTest = process.argv.includes('--smoke-test-file-open');
const smokeTest = process.argv.includes('--smoke-test') || persistenceSmokeTest || fileOpenSmokeTest;
const blockedExternalRequests = [];
let lastSmokeExport = null;
const exportFileTypes = {
  '.html': { name: 'HTML document', extensions: ['html', 'htm'] },
  '.json': { name: 'JSON file', extensions: ['json'] },
  '.md': { name: 'Markdown document', extensions: ['md'] },
  '.txt': { name: 'Text document', extensions: ['txt'] },
  '.pdf': { name: 'PDF document', extensions: ['pdf'] },
  '.png': { name: 'PNG image', extensions: ['png'] }
};

app.setAppUserModelId(APP_ID);
// Smoke tests use a separate, repeatable profile so they never read or modify a real user's study data.
const userDataPath = smokeTest
  ? path.join(app.getPath('temp'), 'OtzarSeforim-SmokeTests')
  : path.join(app.getPath('appData'), 'OtzarSeforim');
app.setPath('userData', userDataPath);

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

  app.whenReady().then(async () => {
    try {
      installOfflineSmokeRequestGuard();
      registerExportHandler();
      await startAssetServer();
      // The reader renders its application menu inside the workspace header.
      Menu.setApplicationMenu(null);
      createWindow();
      configureAutoUpdates();
      // Use the same guarded update-check path for startup and manual checks.
      // This prevents overlapping requests and keeps startup failures silent.
      if (!smokeTest) setTimeout(() => { void checkForAppUpdates(); }, 15000);
      const startupPdf = process.argv.slice(1).find((arg) => /\.pdf$/i.test(arg));
      if (startupPdf) pendingPdfPath = startupPdf;
    } catch (error) {
      const portInUse = error?.code === 'EADDRINUSE';
      const detail = error?.message || String(error);
      const message = portInUse
        ? 'The local application port 49173 is already in use. Close the other application using that port and try again.'
        : 'Otzar Seforim could not initialize its local reader service.';
      dialog.showErrorBox('Otzar Seforim could not start', message + '\n\n' + detail);
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('before-quit', () => {
    if (assetServer) assetServer.close();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

function registerExportHandler() {
  ipcMain.handle('desktop:save-file', async (event, request = {}) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('File export is only available from the Otzar Seforim window.');
    }
    if (typeof request.filename !== 'string' || !(request.bytes instanceof Uint8Array)) {
      throw new Error('The exported file data is invalid.');
    }

    const filename = path.basename(request.filename)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .replace(/[. ]+$/g, '') || 'OtzarSeforim-Export';
    const extension = path.extname(filename).toLowerCase();
    const fileType = exportFileTypes[extension];
    if (!fileType) throw new Error(`Unsupported export type: ${extension || '(none)'}`);

    if (smokeTest) {
      const smokePath = path.join(app.getPath('temp'), `otzar-export-${process.pid}${extension}`);
      const expected = Buffer.from(request.bytes);
      try {
        await fs.writeFile(smokePath, expected);
        const saved = await fs.readFile(smokePath);
        if (!saved.equals(expected)) throw new Error('Exported bytes did not match the selected file data.');
      } finally {
        await fs.rm(smokePath, { force: true });
      }
      lastSmokeExport = { filename, byteLength: expected.length, bytes: expected };
      return { canceled: false, filename };
    }

    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Otzar Seforim export',
      defaultPath: filename,
      filters: [fileType]
    });
    if (result.canceled || !result.filePath) return { canceled: true };

    await fs.writeFile(result.filePath, Buffer.from(request.bytes));
    return { canceled: false, filename: path.basename(result.filePath) };
  });
}


async function startAssetServer() {
  const root = path.resolve(app.getAppPath());
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.cjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.wasm': 'application/wasm',
    '.gz': 'application/gzip',
    '.traineddata': 'application/octet-stream'
  };

  assetServer = http.createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    try {
      const requestUrl = new URL(req.url, 'http://127.0.0.1');
      const relativePath = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, '');
      const filePath = path.resolve(root, relativePath || 'index.html');
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        res.writeHead(403).end();
        return;
      }
      const data = await fs.readFile(filePath);
      const headers = {
        'Content-Type': types[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Content-Length': data.length,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store'
      };
      if (path.extname(filePath).toLowerCase() === '.html') {
        headers['Content-Security-Policy'] = [
          "default-src 'self' data: blob:",
          "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:",
          "font-src 'self' data: blob:",
          "worker-src 'self' blob:",
          "connect-src 'self' data: blob:",
          "media-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'"
        ].join('; ');
      }
      res.writeHead(200, headers);
      if (req.method === 'HEAD') res.end();
      else res.end(data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
  });

  // A stable origin is essential: Chromium keys IndexedDB and localStorage by origin.
  // Keep this port dedicated to the desktop app so study data survives every launch.
  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    assetServer.once('error', onError);
    assetServer.listen(ASSET_SERVER_PORT, '127.0.0.1', () => {
      assetServer.removeListener('error', onError);
      resolve();
    });
  });
  assetServerPort = ASSET_SERVER_PORT;
}

function installOfflineSmokeRequestGuard() {
  if (!smokeTest) return;
  const localOrigin = `http://127.0.0.1:${ASSET_SERVER_PORT}/`;
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*'] },
    (details, callback) => {
      if (details.url.startsWith(localOrigin)) {
        callback({});
        return;
      }
      blockedExternalRequests.push(details.url);
      callback({ cancel: true });
    }
  );
}

function assertNoExternalRequests() {
  if (blockedExternalRequests.length) {
    throw new Error('The desktop app attempted external web requests during its offline smoke test: ' + blockedExternalRequests.join(', '));
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 960,
    minWidth: 980,
    minHeight: 680,
    show: !smokeTest,
    backgroundColor: '#f2f3f5',
    title: 'Otzar Seforim — אוצר הספרים',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  // Replace the previous window's listener if the app window is recreated.
  if (readerReadyHandler) ipcMain.removeListener('desktop:reader-ready', readerReadyHandler);
  readerReadyHandler = (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents || fileOpenSmokeTest) return;
    if (!pendingPdfPath || openingPdf) return;
    const fileToOpen = pendingPdfPath;
    pendingPdfPath = null;
    setImmediate(() => openPdfPath(fileToOpen, { force: true }));
  };
  ipcMain.on('desktop:reader-ready', readerReadyHandler);

  let readerReadyPromise = Promise.resolve();
  if (smokeTest) {
    const smokeDiagnostics = [];
    const recordSmokeDiagnostic = (message) => {
      smokeDiagnostics.push(String(message));
      if (smokeDiagnostics.length > 20) smokeDiagnostics.shift();
    };
    mainWindow.webContents.on('console-message', (_event, details) => {
      if (details && details.level >= 2) {
        recordSmokeDiagnostic(`Renderer console error: ${details.message} (${details.sourceId || 'unknown source'}:${details.lineNumber || 0})`);
      }
    });
    mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
      recordSmokeDiagnostic(`Preload error in ${preloadPath}: ${error.message || error}`);
    });
    mainWindow.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (isMainFrame) recordSmokeDiagnostic(`Main-frame load failed (${code}): ${description} — ${url}`);
    });
    mainWindow.webContents.on('render-process-gone', (_event, details) => {
      recordSmokeDiagnostic(`Renderer process exited: ${details.reason} (exit code ${details.exitCode})`);
    });

    readerReadyPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(async () => {
        ipcMain.removeListener('desktop:reader-ready', onReaderReady);
        let readerState = null;
        try {
          readerState = await mainWindow.webContents.executeJavaScript(`({
            readyState: document.readyState,
            initStage: window.__readerInitStage || 'not-started',
            hasDesktopBridge: Boolean(window.desktopAPI),
            hasPdfJs: Boolean(window.pdfjsLib),
            hasPdfViewer: Boolean(window.pdfjsViewer?.PDFViewer),
            viewerExports: Object.keys(window.pdfjsViewer || {}).sort(),
            initError: window.__readerInitError || null
          })`);
        } catch (error) {
          readerState = { diagnosticError: error.message };
        }
        const newline = String.fromCharCode(10);
        const diagnostics = smokeDiagnostics.length
          ? newline + 'Diagnostics:' + newline + '- ' + smokeDiagnostics.join(newline + '- ')
          : newline + 'No renderer, preload, or navigation errors were reported.';
        reject(new Error('The reader did not finish initializing its native file-open listener after 60 seconds.' +
          newline + 'Reader startup state: ' + JSON.stringify(readerState) + diagnostics));
      }, 60_000);
      const onReaderReady = (event) => {
        if (event.sender !== mainWindow.webContents) return;
        clearTimeout(timeout);
        ipcMain.removeListener('desktop:reader-ready', onReaderReady);
        resolve();
      };
      ipcMain.on('desktop:reader-ready', onReaderReady);
    });
  }

  mainWindow.loadURL(`http://127.0.0.1:${assetServerPort}/desktop/index.html`);
  if (smokeTest) {
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        await readerReadyPromise;
        if (fileOpenSmokeTest) {
          const startupPdf = process.argv.find((arg) => /\.pdf$/i.test(arg));
          if (!startupPdf) throw new Error('The packaged PDF launch test did not receive a PDF path.');
          // Wait until the renderer has registered its native file-open listener before sending the PDF.
          const openResult = await openPdfPath(path.resolve(startupPdf), { force: true });
          if (!openResult?.sent) throw new Error('The packaged file-open request was not dispatched: ' + JSON.stringify(openResult));
          const expectedTitle = path.basename(startupPdf).replace(/\.pdf$/i, '');
          const opened = await mainWindow.webContents.executeJavaScript(`new Promise((resolve) => {
            const deadline = Date.now() + 20000;
            const check = () => {
              const welcome = document.getElementById('welcomeScreen');
              const title = document.getElementById('activeSeferTitle')?.textContent?.trim();
              const canvas = document.getElementById('pdfCanvasA');
              if (welcome?.classList.contains('hidden') && title === ${JSON.stringify(expectedTitle)} && canvas?.width > 300 && canvas?.height > 150) return resolve(true);
              if (Date.now() > deadline) return resolve(false);
              setTimeout(check, 100);
            };
            check();
          })`);
          if (!opened) {
            const diagnostics = await mainWindow.webContents.executeJavaScript(`(() => ({
              welcomeHidden: document.getElementById('welcomeScreen')?.classList.contains('hidden') || false,
              title: document.getElementById('activeSeferTitle')?.textContent?.trim() || '',
              canvasWidth: document.getElementById('pdfCanvasA')?.width || 0,
              canvasHeight: document.getElementById('pdfCanvasA')?.height || 0,
              pageNumber: document.getElementById('pageNumberInput')?.value || '',
              toast: document.getElementById('toastContainer')?.textContent?.trim() || ''
            }))()`);
            throw new Error('The PDF passed on the Windows command line was not opened and rendered. Reader state: ' + JSON.stringify(diagnostics));
          }
          assertNoExternalRequests();
          process.stdout.write('Windows PDF file-association launch smoke test passed.\\n');
          app.quit();
          return;
        }
        if (persistenceSmokeTest) {
          const persisted = await mainWindow.webContents.executeJavaScript(`new Promise((resolve, reject) => {
            const request = indexedDB.open('OtzarSeforimOfflineDB');
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const db = request.result;
              const tx = db.transaction('sefer_metadata', 'readwrite');
              const store = tx.objectStore('sefer_metadata');
              const get = store.get('__desktop_persistence_smoke__');
              get.onsuccess = () => {
                const ok = get.result?.persistenceSmoke === 'saved';
                if (ok) store.delete('__desktop_persistence_smoke__');
              };
              tx.oncomplete = () => { db.close(); resolve(get.result?.persistenceSmoke === 'saved'); };
              tx.onerror = () => { db.close(); reject(tx.error); };
            };
          })`);
          if (!persisted) throw new Error('IndexedDB study metadata did not persist across app launches');
          const sidebarsRestored = await mainWindow.webContents.executeJavaScript(`(() => {
            const leftHidden = getComputedStyle(document.getElementById('leftSidebar')).display === 'none';
            const rightHidden = getComputedStyle(document.getElementById('rightSidebar')).display === 'none';
            return leftHidden === ${!legacyPersistenceSmokeTest} && rightHidden;
          })()`);
          if (!sidebarsRestored) throw new Error(legacyPersistenceSmokeTest
            ? 'Legacy sidebar preferences did not migrate to the default layout'
            : 'Closed sidebar preferences did not persist across app launches');
          assertNoExternalRequests();
          process.stdout.write('Desktop storage persistence smoke test passed.\\n');
          app.quit();
          return;
        }
        const result = await mainWindow.webContents.executeJavaScript(`(async () => {
          const failures = [];
          if (!window.desktopAPI) failures.push('preload bridge');
          if (typeof window.desktopAPI?.saveFile !== 'function') failures.push('native export bridge');
          if (!window.pdfjsLib) failures.push('PDF.js');
          if (!window.pdfjsViewer?.PDFViewer) failures.push('PDF.js continuous viewer');
          if (!window.PDFLib) failures.push('PDF-Lib');
          if (!window.Tesseract) failures.push('Tesseract.js');
          const credit = document.querySelector('#windowsDefaultModal img[src$="dicta-credit.png"]');
          if (!credit || !credit.naturalWidth || !credit.parentElement.textContent.includes('DictaRashi')) {
            failures.push('bundled DictaRashi attribution');
          }
          if (failures.length) throw new Error('Missing runtime globals: ' + failures.join(', '));

          const uiFonts = await document.fonts.load('12px "Plus Jakarta Sans"');
          if (!uiFonts.length) throw new Error('Local Plus Jakarta Sans font did not load');

          const sourcePdf = await PDFLib.PDFDocument.create();
          const sourcePage = sourcePdf.addPage([320, 420]);
          sourcePage.drawText('Selectable PDF text test', { x: 24, y: 380, size: 12 });
          sourcePdf.addPage([320, 420]).drawText('Second page', { x: 24, y: 380, size: 12 });
          sourcePdf.addPage([320, 420]).drawText('Third page', { x: 24, y: 380, size: 12 });
          const sourceBytes = await sourcePdf.save();
          const exportResult = await window.desktopAPI.saveFile(
            'Offline Smoke Test.json',
            new TextEncoder().encode('{"offline":true}')
          );
          if (exportResult?.canceled || exportResult?.filename !== 'Offline Smoke Test.json') {
            throw new Error('Native export IPC did not save its test data');
          }
          const pdf = await pdfjsLib.getDocument({
            data: new Uint8Array(sourceBytes),
            cMapUrl: new URL('../node_modules/pdfjs-dist/cmaps/', location.href).href,
            cMapPacked: true,
            standardFontDataUrl: new URL('../node_modules/pdfjs-dist/standard_fonts/', location.href).href,
            iccUrl: new URL('../node_modules/pdfjs-dist/iccs/', location.href).href,
            wasmUrl: new URL('../node_modules/pdfjs-dist/wasm/', location.href).href,
            isEvalSupported: false
          }).promise;
          const page = await pdf.getPage(1);
          const viewport = page.getViewport({ scale: 1 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          if (canvas.width < 100 || canvas.height < 100) throw new Error('PDF.js rendered an invalid canvas');

          const langPath = new URL('./vendor/tessdata/', location.href).href;
          const workerPath = new URL('../node_modules/tesseract.js/dist/worker.min.js', location.href).href;
          const corePath = new URL('../node_modules/tesseract.js-core/', location.href).href;
          for (const language of ['heb_rivok', 'phist_v2', 'heocr_literature', 'heocr_pointed', 'DictaRashi']) {
            const worker = await Tesseract.createWorker(language, 1, {
              langPath, workerPath, corePath, gzip: false, cacheMethod: 'none'
            });
            await worker.terminate();
          }
          await document.fonts.load('96px "Frank Ruhl Libre"');
          const ocrCanvas = document.createElement('canvas');
          ocrCanvas.width = 1000;
          ocrCanvas.height = 260;
          const ocrContext = ocrCanvas.getContext('2d');
          ocrContext.fillStyle = '#fff';
          ocrContext.fillRect(0, 0, ocrCanvas.width, ocrCanvas.height);
          ocrContext.fillStyle = '#111';
          ocrContext.font = '96px "Frank Ruhl Libre"';
          ocrContext.direction = 'rtl';
          ocrContext.textAlign = 'center';
          ocrContext.fillText('שלום עולם', 500, 165);
          const ocrWorker = await Tesseract.createWorker('heocr_literature', 1, {
            langPath, workerPath, corePath, gzip: false, cacheMethod: 'none'
          });
          let ocrResult;
          try { ocrResult = await ocrWorker.recognize(ocrCanvas); }
          finally { await ocrWorker.terminate(); }
          if (!/[\u05D0-\u05EA]/.test(ocrResult?.data?.text || '')) {
            throw new Error('Bundled HeOCR Literature model initialized but did not recognize the Hebrew OCR smoke sample.');
          }
          const pdfBase64 = btoa(String.fromCharCode(...sourceBytes));
          return { ok: true, pdfPages: pdf.numPages, font: uiFonts.some(face => face.status === 'loaded'), ocr: ['heb_rivok', 'phist_v2', 'heocr_literature', 'heocr_pointed', 'DictaRashi'], pdfBase64 };
        })()`);
        if (!result?.ok || !result.pdfBase64) throw new Error('Desktop smoke test returned an invalid result');
        const sidebarLayouts = await mainWindow.webContents.executeJavaScript(`(() => {
          const set = (side, open) => {
            const sidebar = document.getElementById(side.toLowerCase() + 'Sidebar');
            const button = document.getElementById('btnToggle' + side + 'Sidebar');
            if (sidebar.classList.contains('collapsed') === open) button.click();
            return (getComputedStyle(sidebar).display !== 'none') === open &&
              button.getAttribute('aria-expanded') === String(open);
          };
          const width = () => document.getElementById('readingStage').clientWidth;
          if (!set('Left', true) || !set('Right', true)) return false;
          const bothOpen = width();
          if (!set('Left', false)) return false;
          const onlyRight = width();
          if (!set('Right', false) || !set('Left', true)) return false;
          const onlyLeft = width();
          if (!set('Left', false)) return false;
          const bothClosed = width();
          return bothClosed > onlyLeft && bothClosed > onlyRight &&
            onlyLeft > bothOpen && onlyRight > bothOpen;
        })()`);
        if (!sidebarLayouts) throw new Error('Independent sidebar toggles did not resize the reading area correctly.');
        mainWindow.webContents.send('desktop:open-pdf', {
          name: 'Offline Smoke Test.pdf',
          bytes: new Uint8Array(Buffer.from(result.pdfBase64, 'base64')),
          forcePageMode: true
        });
        const opened = await mainWindow.webContents.executeJavaScript(`new Promise((resolve) => {
          const deadline = Date.now() + 10000;
          const check = () => {
            const welcome = document.getElementById('welcomeScreen');
            const title = document.getElementById('activeSeferTitle')?.textContent?.trim();
            const canvas = document.getElementById('pdfCanvasA');
            if (welcome?.classList.contains('hidden') && title === 'Offline Smoke Test' && canvas?.width > 300 && canvas?.height > 150) return resolve(true);
            if (Date.now() > deadline) return resolve(false);
            setTimeout(check, 100);
          };
          check();
        })`);
        if (!opened) {
          const snapshot = await mainWindow.webContents.executeJavaScript(`(() => ({
            welcomeHidden: document.getElementById('welcomeScreen')?.classList.contains('hidden'),
            title: document.getElementById('activeSeferTitle')?.textContent?.trim(),
            canvasWidth: document.getElementById('pdfCanvasA')?.width || 0,
            canvasHeight: document.getElementById('pdfCanvasA')?.height || 0,
            scrollPressed: document.getElementById('btnToggleScroll')?.getAttribute('aria-pressed'),
            scrollContainerHidden: document.getElementById('continuousScrollContainer')?.classList.contains('hidden')
          }))()`);
          const diagnostics = smokeDiagnostics.length ? '\\nDiagnostics: ' + smokeDiagnostics.join(' | ') : '';
          throw new Error('The native Open Sefer bridge did not render its test PDF. Snapshot: ' + JSON.stringify(snapshot) + diagnostics);
        }

        const wheelNavigation = await mainWindow.webContents.executeJavaScript(`(async () => {
          const byId = id => document.getElementById(id);
          if (['left', 'right'].some(side => getComputedStyle(byId(side + 'Sidebar')).display !== 'none')) {
            return 'opening a PDF reopened a sidebar';
          }
          if (byId('spreadText').textContent.trim() !== '1-Page') byId('btnToggleSpread').click();
          const viewport = byId('bookViewport');
          const overlay = byId('ocrCanvasA');
          const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
          const waitFor = async predicate => {
            const deadline = Date.now() + 8000;
            while (Date.now() < deadline) {
              if (predicate()) return true;
              await wait(25);
            }
            return false;
          };
          const wheel = (deltaY, extra = {}) => {
            const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true, ...extra });
            viewport.dispatchEvent(event);
            return event.defaultPrevented;
          };
          const zoom = byId('zoomSlider');
          zoom.value = '300';
          zoom.dispatchEvent(new Event('input'));
          if (!await waitFor(() => viewport.scrollHeight > viewport.clientHeight + 100 &&
            overlay.width === parseInt(byId('pdfCanvasA').style.width, 10))) return 'zoomed page did not overflow';
          const key = (key, code = key, extra = {}) => {
            const event = new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, ...extra });
            document.body.dispatchEvent(event);
            return event.defaultPrevented;
          };
          viewport.scrollTop = 100;
          key('ArrowDown');
          if (viewport.scrollTop !== 140 || overlay.dataset.pageNumber !== '1') return 'down arrow did not scroll gradually';
          key('ArrowUp');
          if (viewport.scrollTop !== 100 || overlay.dataset.pageNumber !== '1') return 'up arrow did not scroll gradually';
          viewport.scrollTop = 0;
          if (wheel(120) || overlay.dataset.pageNumber !== '1') return 'wheel intercepted scrolling within a page';
          viewport.scrollTop = viewport.scrollHeight;
          for (let i = 0; i < 8; i++) wheel(120);
          if (overlay.dataset.pageNumber !== '1') return 'in-page momentum turned the page';
          await wait(350);
          wheel(120, { buttons: 1 });
          wheel(120, { buttons: 1 });
          if (overlay.dataset.pageNumber !== '1') return 'wheel during scrollbar drag turned page';
          await wait(350);
          if (!wheel(120)) return 'responsive edge notch did not trigger page navigation';
          // Keep sending momentum without a pause; no extra turn may start.
          for (let i = 0; i < 8; i++) wheel(-120);
          if (!await waitFor(() => overlay.dataset.pageNumber === '2')) return 'deliberate edge wheel did not advance or momentum reversed it';
          if (viewport.scrollTop > 2) return 'next page did not start at the top';
          await wait(350);
          for (let i = 0; i < 7; i++) wheel(-12);
          if (!await waitFor(() => overlay.dataset.pageNumber === '1')) return 'deliberate trackpad deltas did not go back';
          if (viewport.scrollTop < viewport.scrollHeight - viewport.clientHeight - 2) return 'previous page did not start at the bottom';
          await wait(350);
          viewport.scrollTop = 0;
          wheel(-120);
          wheel(-120);
          if (overlay.dataset.pageNumber !== '1') return 'wheel went before first page';
          // Careful mode still requires two wheel notches at zoom.
          const sensitivity = byId('pageTurnSensitivity');
          sensitivity.value = 'careful'; sensitivity.dispatchEvent(new Event('change'));
          viewport.scrollTop = viewport.scrollHeight;
          await wait(350);
          wheel(120);
          if (overlay.dataset.pageNumber !== '1' || byId('pageNumberInput').value !== '1') return 'careful mode turned too soon';
          wheel(120);
          if (!await waitFor(() => overlay.dataset.pageNumber === '2')) return 'careful mode did not advance';
          const forward = byId('pageScrubber').style.direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
          const backward = forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
          key(backward);
          if (!await waitFor(() => overlay.dataset.pageNumber === '1')) return 'horizontal arrow did not turn backwards';
          key(forward);
          if (!await waitFor(() => overlay.dataset.pageNumber === '2')) return 'horizontal arrow did not turn forwards';
          key(backward);
          if (!await waitFor(() => overlay.dataset.pageNumber === '1')) return 'horizontal arrow did not return to page one';
          sensitivity.value = 'responsive'; sensitivity.dispatchEvent(new Event('change'));
          byId('btnFitPage').click();
          if (!await waitFor(() => viewport.scrollHeight <= viewport.clientHeight + 4)) return 'fit-page did not restore layout';
          await wait(350);
          viewport.scrollTop = viewport.scrollHeight;
          wheel(120);
          for (let i = 0; i < 8; i++) wheel(120);
          if (!await waitFor(() => overlay.dataset.pageNumber === '2')) return 'fit-page wheel failed or momentum skipped a page';
          await wait(350);
          viewport.scrollTop = 0;
          wheel(-120);
          if (!await waitFor(() => overlay.dataset.pageNumber === '1')) return 'fit-page wheel did not go back';
          return true;
        })()`);
        if (wheelNavigation !== true) throw new Error('Page-mode wheel regression: ' + wheelNavigation);

        const highlightCheck = await mainWindow.webContents.executeJavaScript(`(async () => {
          const byId = id => document.getElementById(id);
          const canvas = byId('hlCanvasA');
          const density = byId('highlightDensity');
          byId('btnToolHighlight').click();
          const rect = canvas.getBoundingClientRect();
          const x = rect.left + rect.width * .3, y = rect.top + rect.height * .3;
          const draw = () => {
            canvas.dispatchEvent(new MouseEvent('mousedown', {button: 0, buttons: 1, clientX: x, clientY: y, bubbles: true, cancelable: true}));
            window.dispatchEvent(new MouseEvent('mousemove', {buttons: 1, clientX: x + 60, clientY: y, cancelable: true}));
            window.dispatchEvent(new MouseEvent('mouseup', {button: 0, clientX: x + 60, clientY: y}));
          };
          const alpha = () => canvas.getContext('2d').getImageData(Math.round((x + 30 - rect.left) / rect.width * canvas.width),
            Math.round((y - rect.top) / rect.height * canvas.height), 1, 1).data[3];
          density.value = '25'; density.dispatchEvent(new Event('input'));
          draw();
          const light = alpha();
          density.value = '75'; density.dispatchEvent(new Event('input'));
          draw();
          if (!(light > 40 && light < 90 && alpha() > 180)) return 'density did not change stroke opacity';
          density.focus();
          density.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
          if (alpha() !== light) return 'Ctrl+Z failed with the density slider focused';
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ז', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
          if (alpha() !== 0) return 'Ctrl+Z failed for the Hebrew keyboard or repeated undo';
          density.value = '38'; density.dispatchEvent(new Event('input')); density.blur();
          byId('btnToolRead').click();
          return true;
        })()`);
        if (highlightCheck !== true) throw new Error('Highlight density/undo regression: ' + highlightCheck);

        const continuousOpened = await mainWindow.webContents.executeJavaScript(`new Promise((resolve) => {
          const button = document.getElementById('btnToggleScroll');
          if (!button) return resolve(false);
          button.click();
          const deadline = Date.now() + 15000;
          const check = () => {
            const container = document.getElementById('continuousScrollContainer');
            const canvas = container?.querySelector('.page canvas');
            const textLayer = container?.querySelector('.textLayer');
            const hasSelectableText = textLayer?.textContent?.includes('Selectable PDF text test');
            if (container && !container.classList.contains('hidden') && canvas?.width > 300 && canvas?.height > 300 && hasSelectableText) return resolve(true);
            if (Date.now() > deadline) return resolve(false);
            setTimeout(check, 100);
          };
          check();
        })`);
        if (!continuousOpened) throw new Error('Continuous scroll mode did not render the PDF and its selectable text layer.');
        const continuousWheel = await mainWindow.webContents.executeJavaScript(`(() => {
          const container = document.getElementById('continuousScrollContainer');
          const wheel = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
          container.dispatchEvent(wheel);
          const before = container.scrollTop;
          document.body.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', code:'ArrowDown', bubbles:true, cancelable:true}));
          return !wheel.defaultPrevented && container.scrollTop > before;
        })()`);
        if (!continuousWheel) throw new Error('Continuous mode incorrectly intercepts native wheel scrolling.');
        await mainWindow.webContents.executeJavaScript(`document.getElementById('btnToggleScroll')?.click()`);

        const zoomResult = await mainWindow.webContents.executeJavaScript(`(async () => {
          const canvas = document.getElementById('pdfCanvasA');
          const overlay = document.getElementById('ocrCanvasA');
          const original = parseInt(canvas.style.width, 10);
          const waitFor = async (matches) => {
            const deadline = Date.now() + 5000;
            while (Date.now() < deadline) {
              const width = parseInt(canvas.style.width, 10);
              if (matches(width) && width === overlay.width) return true;
              await new Promise(resolve => setTimeout(resolve, 25));
            }
            return false;
          };
          document.getElementById('btnZoomIn').click();
          if (!await waitFor(width => width > original)) return false;
          document.getElementById('btnZoomOut').click();
          return waitFor(width => width === original);
        })()`);
        if (!zoomResult) throw new Error('Zoom did not redraw the PDF and OCR selection overlay at matching sizes.');

        const cachedPreviewReady = await mainWindow.webContents.executeJavaScript(`(() => {
          const slider = document.getElementById('pageScrubber');
          const preview = document.getElementById('pageScrubberPreview');
          slider.dispatchEvent(new Event('input'));
          const canvas = preview.querySelector('canvas');
          const ready = preview.querySelector('span').textContent === 'Page 1'
            && !preview.classList.contains('hidden') && !canvas.classList.contains('hidden');
          slider.dispatchEvent(new Event('pointerleave'));
          return ready;
        })()`);
        if (!cachedPreviewReady) throw new Error('The page scrubber did not immediately reuse the rendered page thumbnail.');

        const columnLayoutResult = await mainWindow.webContents.executeJavaScript(`(() => {
          const detect = window.__desktopTestHooks?.detectHebrewOcrColumns;
          if (typeof detect !== 'function') return { ok: false, reason: 'desktop OCR test hook was not registered' };
          const makePage = (singleColumn) => {
            const canvas = document.createElement('canvas');
            canvas.width = 1200; canvas.height = 1200;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1200, 1200);
            ctx.fillStyle = '#111';
            for (let row = 0; row < 30; row++) {
              const y = 60 + row * 35;
              if (singleColumn) {
                ctx.fillRect(80, y, 1040, 12);
              } else {
                for (let x = 80; x < 540; x += 22) ctx.fillRect(x, y, 18, 12);
                for (let x = 660; x < 1120; x += 22) ctx.fillRect(x, y, 18, 12);
              }
            }
            return canvas;
          };
          const two = detect(makePage(false));
          const one = detect(makePage(true));
          return {
            ok: Array.isArray(two) && two.length === 2 && one === null,
            twoColumnRegions: Array.isArray(two) ? two.length : null,
            singleColumnResult: one === null ? 'rejected' : Array.isArray(one) ? one.length + ' regions' : typeof one
          };
        })()`);
        if (!columnLayoutResult?.ok) throw new Error('OCR layout detection failed its two-column versus single-column regression test: ' + JSON.stringify(columnLayoutResult));

        // Exercise the actual reader export button, not just the low-level preload bridge.
        lastSmokeExport = null;
        const expectedBackupName = `OtzarSeforim_Study_Data_${new Date().toISOString().slice(0, 10)}.json`;
        await mainWindow.webContents.executeJavaScript(
          `document.getElementById('btnExportBackupJson')?.click()`
        );
        const readerExport = await new Promise((resolve) => {
          const deadline = Date.now() + 10000;
          const check = () => {
            if (lastSmokeExport?.filename === expectedBackupName) return resolve(lastSmokeExport);
            if (Date.now() > deadline) return resolve(null);
            setTimeout(check, 50);
          };
          check();
        });
        if (!readerExport || readerExport.byteLength === 0) {
          throw new Error('The reader Study Data export did not reach the native Save As bridge');
        }

        // End-to-end document OCR: create image-only Hebrew pages (including a
        // rotated source page), preserve an existing text page, export both formats,
        // and check the real PDF.js text extraction and rendered pixels.
        const scannedBook = await mainWindow.webContents.executeJavaScript(`(async () => {
          await document.fonts.load('48px "Frank Ruhl Libre"');
          const canvas = document.createElement('canvas');
          canvas.width = 900;
          canvas.height = 600;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 900, 600);
          ctx.fillStyle = 'black'; ctx.font = '48px "Frank Ruhl Libre"';
          ctx.direction = 'rtl'; ctx.textAlign = 'right';
          ['בראשית ברא אלהים את השמים ואת הארץ', 'והארץ היתה תהו ובהו וחשך על פני תהום',
            'ויאמר אלהים יהי אור ויהי אור', 'וירא אלהים את האור כי טוב']
            .forEach((line, i) => ctx.fillText(line, 870, 100 + i * 110));
          const doc = await PDFLib.PDFDocument.create();
          const image = await doc.embedPng(canvas.toDataURL());
          doc.addPage([432, 288]).drawImage(image, { x: 0, y: 0, width: 432, height: 288 });
          const rotated = doc.addPage([288, 432]);
          rotated.drawImage(image, { x: 288, y: 0, width: 432, height: 288, rotate: PDFLib.degrees(90) });
          rotated.setRotation(PDFLib.degrees(90));
          doc.addPage([432, 288]).drawText('Existing digital text is already searchable.', { x: 16, y: 160, size: 13 });
          const bytes = await doc.save();
          window.__documentOcrSmokeSource = bytes;
          return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
        })()`);
        mainWindow.webContents.send('desktop:open-pdf', {
          name: 'Document OCR Smoke Test.pdf', bytes: new Uint8Array(Buffer.from(scannedBook, 'base64')), forcePageMode: true
        });
        const batchCompleted = await mainWindow.webContents.executeJavaScript(`(async () => {
          const byId = id => document.getElementById(id);
          const waitFor = async (predicate, timeout = 20000) => {
            const deadline = Date.now() + timeout;
            while (Date.now() < deadline) {
              if (predicate()) return true;
              await new Promise(resolve => setTimeout(resolve, 50));
            }
            return false;
          };
          if (!await waitFor(() => byId('activeSeferTitle').textContent.trim() === 'Document OCR Smoke Test'
            && byId('ocrCanvasA').dataset.pageNumber === '1')) return 'Could not open scanned book';
          byId('btnDocumentOcr').click();
          if (byId('documentOcrLast').value !== '3') return 'Incorrect default OCR range';
          byId('documentOcrModel').value = 'heb_best';
          byId('documentOcrSkipText').checked = true;
          byId('btnStartDocumentOcr').click();
          if (!await waitFor(() => !byId('btnSaveDocumentOcrPdf').disabled, 120000)) return byId('documentOcrStatus').textContent;
          const status = byId('documentOcrStatus').textContent;
          return status.includes('3 processed; 1 reused existing text; 0 had no recognized text; 0 failed.') ? true : status;
        })()`);
        if (batchCompleted !== true) throw new Error('Document OCR failed: ' + batchCompleted);
        async function waitForOcrExport(buttonId, filename) {
          lastSmokeExport = null;
          const clicked = await mainWindow.webContents.executeJavaScript(`(async () => {
            const button = document.getElementById(${JSON.stringify(buttonId)});
            const deadline = Date.now() + 10000;
            while (button.disabled && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
            if (button.disabled) return false;
            button.click();
            return true;
          })()`);
          if (!clicked) throw new Error('OCR export button did not become available.');
          const deadline = Date.now() + 20000;
          while (Date.now() < deadline) {
            if (lastSmokeExport?.filename === filename) return lastSmokeExport.bytes;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error('Document OCR did not export ' + filename);
        }
        const ocrText = await waitForOcrExport('btnSaveDocumentOcrText', 'Document OCR Smoke Test_OCR.txt');
        const text = ocrText.toString('utf8');
        if (!text.includes('בראשית ברא אלהים') || !text.includes('--- PDF page 2 ---') || !text.includes('Existing digital text')) {
          throw new Error('Document OCR did not export ordered Hebrew text and page boundaries.');
        }
        const ocrPdf = await waitForOcrExport('btnSaveDocumentOcrPdf', 'Document OCR Smoke Test_searchable.pdf');
        const verified = await mainWindow.webContents.executeJavaScript(`(async () => {
          const options = { isEvalSupported: false, cMapUrl: new URL('../node_modules/pdfjs-dist/cmaps/', location.href).href,
            cMapPacked: true, standardFontDataUrl: new URL('../node_modules/pdfjs-dist/standard_fonts/', location.href).href,
            wasmUrl: new URL('../node_modules/pdfjs-dist/wasm/', location.href).href };
          const originalTask = pdfjsLib.getDocument({ ...options, data: window.__documentOcrSmokeSource.slice() });
          const searchableTask = pdfjsLib.getDocument({ ...options, data: Uint8Array.from(atob(${JSON.stringify(ocrPdf.toString('base64'))}), c => c.charCodeAt(0)) });
          const [original, searchable] = await Promise.all([originalTask.promise, searchableTask.promise]);
          if (searchable.numPages !== original.numPages) return 'Page count changed';
          for (let i = 1; i <= original.numPages; i++) {
            const [a, b] = await Promise.all([original.getPage(i), searchable.getPage(i)]);
            const render = async page => {
              const viewport = page.getViewport({ scale: 1.5 });
              const canvas = document.createElement('canvas');
              canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
              await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
              return canvas.toDataURL();
            };
            if (await render(a) !== await render(b)) return 'Page artwork changed on page ' + i;
            const recognized = (await b.getTextContent()).items.map(item => item.str).join(' ').replace(/\\s+/g, ' ');
            if (i < 3 && !recognized.includes('בראשית ברא אלהים')) return 'Hebrew phrase is not searchable on page ' + i + ': ' + recognized;
            if (i === 3 && recognized !== 'Existing digital text is already searchable.') return 'Existing text duplicated or changed';
          }
          await Promise.all([originalTask.destroy(), searchableTask.destroy()]);
          delete window.__documentOcrSmokeSource;
          return true;
        })()`);
        if (verified !== true) throw new Error('Searchable PDF verification failed: ' + verified);
        await mainWindow.webContents.executeJavaScript(`document.getElementById('btnCloseDocumentOcr').click()`);
        process.stdout.write('Whole-document OCR exports passed: Hebrew phrases, rotated pages, original artwork, existing text.\\n');

        // Faded English page: the same image enhancement and model selection
        // must work for single-page recognition and searchable document export.
        const englishScan = await mainWindow.webContents.executeJavaScript(`(async () => {
          const canvas = document.createElement('canvas');
          canvas.width = 900; canvas.height = 600;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#dedede'; ctx.fillRect(0, 0, 900, 600);
          ctx.fillStyle = '#a9a9a9'; ctx.font = '46px Arial';
          ['Searchable English document', 'The quick brown fox jumps',
           'Over the lazy sleeping dog', 'This is a faded printed page']
            .forEach((line, i) => ctx.fillText(line, 40, 100 + 110 * i));
          const enhanced = window.__desktopTestHooks.prepareOcrInput(canvas, 'eng_best');
          const oldPixels = ctx.getImageData(0, 0, 900, 600).data;
          const newPixels = enhanced.getContext('2d').getImageData(0, 0, 900, 600).data;
          if (oldPixels[0] === newPixels[0] || newPixels[0] !== 255 || oldPixels[0] !== 222)
            throw new Error('Contrast did not enhance a faded scan without altering its source.');
          const doc = await PDFLib.PDFDocument.create();
          const image = await doc.embedPng(canvas.toDataURL());
          doc.addPage([432, 288]).drawImage(image, { x: 0, y: 0, width: 432, height: 288 });
          const bytes = await doc.save();
          window.__englishOcrSource = bytes;
          return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
        })()`);
        mainWindow.webContents.send('desktop:open-pdf', {
          name: 'English OCR Smoke Test.pdf', bytes: new Uint8Array(Buffer.from(englishScan, 'base64')), forcePageMode: true
        });
        const englishCompleted = await mainWindow.webContents.executeJavaScript(`(async () => {
          const byId = id => document.getElementById(id);
          const waitFor = async (predicate, timeout = 20000) => {
            const deadline = Date.now() + timeout;
            while (Date.now() < deadline) {
              if (predicate()) return true;
              await new Promise(resolve => setTimeout(resolve, 50));
            }
            return false;
          };
          if (!await waitFor(() => byId('activeSeferTitle').textContent.trim() === 'English OCR Smoke Test'
            && byId('ocrCanvasA').dataset.pageNumber === '1')) return 'Could not open English scan';
          // The reader contrast belongs to the current document only. It
          // must leave raw page pixels and annotation canvas styling untouched.
          const pageCanvas = byId('pdfCanvasA');
          const originalPixels = pageCanvas.toDataURL();
          const readerContrast = byId('readingContrast');
          readerContrast.value = '250';
          readerContrast.dispatchEvent(new Event('input'));
          readerContrast.dispatchEvent(new Event('change'));
          if (getComputedStyle(pageCanvas).filter === 'none' || getComputedStyle(byId('hlCanvasA')).filter !== 'none'
            || pageCanvas.toDataURL() !== originalPixels) return 'Reader contrast changed raw pixels or failed to apply';
          byId('btnDocumentOcr').click();
          byId('documentOcrModel').value = 'eng_best';
          byId('btnStartDocumentOcr').click();
          if (!await waitFor(() => !byId('btnSaveDocumentOcrPdf').disabled, 120000)) return byId('documentOcrStatus').textContent;
          const status = byId('documentOcrStatus').textContent;
          return status.includes('1 processed; 0 reused existing text; 0 had no recognized text; 0 failed.') ? true : status;
        })()`);
        if (englishCompleted !== true) throw new Error('English document OCR failed: ' + englishCompleted);
        const englishText = await waitForOcrExport('btnSaveDocumentOcrText', 'English OCR Smoke Test_OCR.txt');
        if (!englishText.toString('utf8').includes('Searchable English document')) throw new Error('English text export did not recognize the faded scan.');
        const englishPdf = await waitForOcrExport('btnSaveDocumentOcrPdf', 'English OCR Smoke Test_searchable.pdf');
        const englishVerified = await mainWindow.webContents.executeJavaScript(`(async () => {
          const original = pdfjsLib.getDocument({ data: window.__englishOcrSource.slice(), isEvalSupported: false });
          const searchable = pdfjsLib.getDocument({ data: Uint8Array.from(atob(${JSON.stringify(englishPdf.toString('base64'))}), c => c.charCodeAt(0)), isEvalSupported: false });
          const [a,b] = await Promise.all([original.promise, searchable.promise]);
          const p1 = await a.getPage(1), p2 = await b.getPage(1);
          const render = async p => {
            const viewport = p.getViewport({ scale: 1.5 });
            const c = document.createElement('canvas');
            c.width = Math.ceil(viewport.width); c.height = Math.ceil(viewport.height);
            await p.render({ canvasContext: c.getContext('2d'), viewport }).promise;
            return c.toDataURL();
          };
          const text = (await p2.getTextContent()).items.map(item => item.str).join(' ');
          const equal = (await render(p1)) === (await render(p2));
          await Promise.all([original.destroy(), searchable.destroy()]);
          delete window.__englishOcrSource;
          return equal && text.includes('Searchable English document');
        })()`);
        if (!englishVerified) throw new Error('English searchable PDF lost recognized text or original artwork.');
        const contrastReset = await mainWindow.webContents.executeJavaScript(`(() => {
          document.getElementById('btnCloseDocumentOcr').click();
          document.getElementById('btnResetReadingContrast').click();
          return getComputedStyle(document.getElementById('pdfCanvasA')).filter === 'none';
        })()`);
        if (!contrastReset) throw new Error('Reader contrast did not reset.');
        process.stdout.write('English OCR and contrast enhancement passed: searchable text and original artwork.\n');

        await mainWindow.webContents.executeJavaScript(`new Promise((resolve, reject) => {
          const request = indexedDB.open('OtzarSeforimOfflineDB');
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction('sefer_metadata', 'readwrite');
            tx.objectStore('sefer_metadata').put({ seferId: '__desktop_persistence_smoke__', persistenceSmoke: 'saved' });
            tx.oncomplete = () => { db.close(); resolve(true); };
            tx.onerror = () => { db.close(); reject(tx.error); };
          };
        })`);
        assertNoExternalRequests();
        process.stdout.write(`Desktop offline smoke test passed: PDF rendering, native file-open IPC, fonts and OCR models ${JSON.stringify(result.ocr)}\\n`);
        await new Promise((resolve) => setTimeout(resolve, 500));
        app.quit();
      } catch (error) {
        console.error('Desktop offline smoke test failed:', error);
        app.exit(1);
      }
    });
  }
  mainWindow.once('ready-to-show', () => {
    if (!smokeTest) mainWindow.show();
    if (pendingPdfPath && !fileOpenSmokeTest) {
      const fileToOpen = pendingPdfPath;
      pendingPdfPath = null;
      openPdfPath(fileToOpen);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const localOrigin = `http://127.0.0.1:${assetServerPort}`;
    if (!url.startsWith(localOrigin + '/') && url !== localOrigin) {
      event.preventDefault();
      if (url.startsWith('https://')) shell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}


let updateCheckRunning = false;

function configureAutoUpdates() {
  if (!app.isPackaged || smokeTest) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('update-available', (info) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:update-status', {
        status: 'downloading',
        version: info.version
      });
    }
  });
  // Keep technical updater diagnostics in the log, never in the user-facing UI.
  autoUpdater.on('error', (error) => {
    console.warn('Otzar Seforim updater:', error?.message || 'unknown update error');
  });
  autoUpdater.on('update-downloaded', async (info) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Update ready',
      message: `Otzar Seforim ${info.version} is ready to install.`,
      detail: 'Restart the app now to install the update. Your study data and PDFs will be kept.',
      buttons: ['Restart and Install', 'Later'],
      defaultId: 0,
      cancelId: 1
    });
    if (choice.response === 0) autoUpdater.quitAndInstall();
  });
}

async function checkForAppUpdates() {
  if (!app.isPackaged) return { status: 'not-installed' };
  if (updateCheckRunning) return { status: 'checking' };
  updateCheckRunning = true;
  try {
    const result = await autoUpdater.checkForUpdates();
    return result?.isUpdateAvailable
      ? { status: 'available', version: result.updateInfo?.version || '' }
      : { status: 'up-to-date', version: app.getVersion() };
  } catch (error) {
    console.warn('Otzar Seforim update check failed:', error?.message || error);
    return { status: 'error' };
  } finally {
    updateCheckRunning = false;
  }
}

ipcMain.handle('desktop:check-for-updates', async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    return { status: 'error' };
  }
  return checkForAppUpdates();
});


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

async function openPdfPath(filePath, options = {}) {
  const force = options.force === true;
  const normalizedPath = path.resolve(filePath);
  if (pendingPdfPath && path.resolve(pendingPdfPath) === normalizedPath) {
    pendingPdfPath = null;
  }
  if (openingPdfPath === normalizedPath) return { duplicate: true };
  if (!mainWindow || openingPdf || (!force && mainWindow.webContents.isLoading())) {
    pendingPdfPath = filePath;
    return { queued: true, loading: Boolean(mainWindow?.webContents.isLoading()), openingPdf };
  }
  openingPdf = true;
  openingPdfPath = normalizedPath;
  try {
    const data = await fs.readFile(filePath);
    mainWindow.webContents.send('desktop:open-pdf', {
      name: path.basename(filePath),
      bytes: new Uint8Array(data),
      forcePageMode: smokeTest
    });
    return { sent: true, path: normalizedPath };
  } catch (error) {
    if (!smokeTest) dialog.showErrorBox('Could not open PDF', error.message || String(error));
    return { error: error.message || String(error) };
  } finally {
    openingPdf = false;
    openingPdfPath = null;
    if (pendingPdfPath && mainWindow && !mainWindow.webContents.isLoading()) {
      const nextPath = pendingPdfPath;
      pendingPdfPath = null;
      setImmediate(() => openPdfPath(nextPath));
    }
  }
}
