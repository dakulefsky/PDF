import { chromium } from 'playwright';

const baseUrl = process.env.BASE_URL || 'http://localhost:4173/';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
const externalRequests = [];
page.on('request', request => {
  const url = request.url();
  if (!url.startsWith(baseUrl) && !url.startsWith('data:') && !url.startsWith('blob:')) {
    externalRequests.push(url);
  }
});

try {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.Tesseract?.createWorker && window.pdfjsLib && window.PDFLib, null, { timeout: 30000 });

  const result = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500;
    canvas.height = 280;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111';
    ctx.textAlign = 'right';
    ctx.direction = 'rtl';
    ctx.font = 'bold 86px "Noto Sans Hebrew", sans-serif';
    ctx.fillText('שלום עולם', 1430, 175);

    let worker;
    try {
      worker = await Tesseract.createWorker('heb_rivok', 1, {
        langPath: './tessdata',
        workerPath: './vendor/tesseract-worker.min.js',
        corePath: './vendor/tesseract-core',
        gzip: false
      });
      const recognized = await worker.recognize(canvas);
      const text = String(recognized?.data?.text || '');
      const hebrewChars = (text.match(/[\u0590-\u05FF]/g) || []).length;
      return { text, hebrewChars, confidence: recognized?.data?.confidence ?? null };
    } finally {
      if (worker) await worker.terminate();
    }
  });

  const columns = await page.evaluate(() => {
    if (typeof window.detectHebrewTwoColumnRegions !== 'function') {
      throw new Error('Two-column detector is not exposed to the browser smoke test.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1900;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111';
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.font = '42px "Noto Sans Hebrew", sans-serif';
    for (let row = 0; row < 16; row++) {
      const y = 120 + row * 105;
      ctx.fillText('שאלות ותשובות בהלכה ובדברי הפוסקים', 745, y);
      ctx.fillText('ביאור הדברים מתוך הסוגיא והראשונים', 1520, y);
    }
    const split = window.detectHebrewTwoColumnRegions(canvas);
    return split ? {
      detected: true,
      gutterX: split.gutterX,
      leftWidth: split.leftRect?.w,
      rightWidth: split.rightRect?.w,
      debug: window.__twoColumnLayoutDebug
    } : { detected: false, debug: window.__twoColumnLayoutDebug };
  });

  console.log('Two-column Hebrew layout smoke result:', JSON.stringify(columns));
  if (!columns.detected) {
    throw new Error('Two-column detector failed to find the central gutter in a synthetic two-column Hebrew page.');
  }
  if (columns.leftWidth < 400 || columns.rightWidth < 400) {
    throw new Error('Two-column detector produced an implausible column crop: ' + JSON.stringify(columns));
  }

  const pdfLoadSmoke = await page.evaluate(async () => {
    const source = await PDFLib.PDFDocument.create();
    const sourcePage = source.addPage([612, 792]);
    sourcePage.drawText('Otzar Seforim PDF loading and rendering check');
    const bytes = await source.save();
    const loaded = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    try {
      const pdfPage = await loaded.getPage(1);
      const viewport = pdfPage.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d', { alpha: false });
      await pdfPage.render({ canvasContext: ctx, viewport }).promise;
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let darkPixels = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] < 180) darkPixels++;
      }
      return { pages: loaded.numPages, width: canvas.width, height: canvas.height, darkPixels };
    } finally {
      await loaded.destroy();
    }
  });
  console.log('PDF load/render smoke result:', JSON.stringify(pdfLoadSmoke));
  if (pdfLoadSmoke.pages !== 1 || pdfLoadSmoke.darkPixels < 20) {
    throw new Error('PDF.js loaded the sample but failed to render its page content.');
  }

  const appLoadSmoke = await page.evaluate(async () => {
    const makePdf = async (title, pageCount, twoColumns = false) => {
      const doc = await PDFLib.PDFDocument.create();
      if (title === 'Latest document') {
        doc.setTitle('Metadata Only Test Sefer');
        doc.setAuthor('Test Author');
        doc.setSubject('MetadataSearchMarker');
        doc.setKeywords(['PDF metadata', 'offline search']);
      }
      const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        const pdfPage = doc.addPage([612, 792]);
        if (twoColumns) {
          for (let row = 0; row < 16; row++) {
            const y = 740 - row * 30;
            pdfPage.drawText('LEFT COLUMN PRINTED TEXT WITH REFERENCES 123456789', { x: 48, y, size: 8.5, font });
            pdfPage.drawText('RIGHT COLUMN PRINTED TEXT WITH REFERENCES 987654321', { x: 330, y, size: 8.5, font });
          }
        } else {
          pdfPage.drawText(title, { x: 48, y: 740, size: 16, font });
        }
      }
      return doc.save();
    };

    const supersededBytes = await makePdf('Superseded document', 1);
    const latestBytes = await makePdf('Latest document', 2, true);
    const firstLoad = window.loadPdfFromBytes(supersededBytes, 'Superseded.pdf');
    const secondLoad = window.loadPdfFromBytes(latestBytes, 'Latest.pdf');
    await Promise.all([firstLoad, secondLoad]);

    const activeTitle = document.getElementById('activeSeferTitle')?.textContent?.trim() || '';
    const totalPages = Number(document.getElementById('totalPagesLabel')?.textContent || 0);
    const sourceCanvas = document.getElementById('pdfCanvasA');
    const logicalCanvas = document.getElementById('ocrCanvasA');
    const split = window.detectHebrewTwoColumnRegions(sourceCanvas);
    if (!split) return { activeTitle, totalPages, columnsDetected: false };

    const logicalW = logicalCanvas.width || sourceCanvas.width;
    const logicalH = logicalCanvas.height || sourceCanvas.height;
    const toLogical = rect => ({
      x: rect.x / sourceCanvas.width * logicalW,
      y: rect.y / sourceCanvas.height * logicalH,
      w: rect.w / sourceCanvas.width * logicalW,
      h: rect.h / sourceCanvas.height * logicalH
    });
    const rightCrop = await window.renderHighDpiPdfCrop(1, toLogical(split.rightRect), sourceCanvas, logicalCanvas);
    const leftCrop = await window.renderHighDpiPdfCrop(1, toLogical(split.leftRect), sourceCanvas, logicalCanvas);
    const countInk = canvas => {
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 180) count++;
      return count;
    };
    return {
      activeTitle, totalPages, columnsDetected: true,
      rightCrop: { width: rightCrop.width, height: rightCrop.height, inkPixels: countInk(rightCrop) },
      leftCrop: { width: leftCrop.width, height: leftCrop.height, inkPixels: countInk(leftCrop) },
      fullPageOcrWidth: 612 * 3.2 + 48
    };
  });
  console.log('App PDF load/cancel and two-column crop smoke result:', JSON.stringify(appLoadSmoke));
  if (appLoadSmoke.activeTitle !== 'Latest' || appLoadSmoke.totalPages !== 2 ||
      !appLoadSmoke.columnsDetected ||
      appLoadSmoke.rightCrop.width >= appLoadSmoke.fullPageOcrWidth * 0.7 ||
      appLoadSmoke.leftCrop.width >= appLoadSmoke.fullPageOcrWidth * 0.7 ||
      appLoadSmoke.rightCrop.inkPixels < 100 || appLoadSmoke.leftCrop.inkPixels < 100) {
    throw new Error('The app PDF loader did not preserve the newest file or its high-resolution two-column crop failed.');
  }

  await page.waitForFunction(
    () => document.getElementById('indexStatusLabel')?.textContent?.startsWith('Indexed metadata'),
    null,
    { timeout: 15000 }
  );
  const metadataIndexSmoke = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('OtzarSeforimOfflineDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const storeNames = Array.from(db.objectStoreNames);
      const records = await new Promise((resolve, reject) => {
        const tx = db.transaction('metadata_index', 'readonly');
        const request = tx.objectStore('metadata_index').getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      });
      return {
        storeNames,
        records: records.map(record => ({ kind: record.kind, text: record.text })),
        hasMetadataMarker: records.some(record => String(record.text).includes('MetadataSearchMarker')),
        hasPageText: records.some(record => /PRINTED TEXT|LEFT COLUMN|RIGHT COLUMN/i.test(String(record.text))),
        hasOcrButton: !!document.getElementById('btnOcrCurrentPageIndex'),
        hasOcrIndexAction: !!document.getElementById('btnOcrSaveToIndex'),
        hasRosheiExpansion: !!document.getElementById('btnOcrExpandRosheiTeivos'),
        hasPageBookmarkRibbons: !!document.getElementById('silkRibbonA') || !!document.getElementById('silkRibbonB'),
        hasLexiconTab: !!document.getElementById('tabPanelLexicon') || !!document.getElementById('lexiconSearchInput'),
        searchDescription: document.getElementById('searchResultsList')?.textContent || '',
        hasPwaInstallButton: !!document.getElementById('btnInstallPwaAction'),
        hasManualUpdateButton: !!document.getElementById('btnCheckAppUpdate'),
        hasDuplicateWindowsDownload: !!document.getElementById('btnDownloadBat'),
        hasWelcomeWindowsDownload: !!document.getElementById('btnWelcomeDownloadExe')
      };
    } finally {
      db.close();
    }
  });
  console.log('Metadata-only index smoke result:', JSON.stringify(metadataIndexSmoke));
  if (!metadataIndexSmoke.hasMetadataMarker || metadataIndexSmoke.hasPageText ||
      metadataIndexSmoke.hasOcrButton || metadataIndexSmoke.hasOcrIndexAction ||
      metadataIndexSmoke.hasRosheiExpansion || metadataIndexSmoke.hasPageBookmarkRibbons ||
      metadataIndexSmoke.hasLexiconTab ||
      metadataIndexSmoke.hasPwaInstallButton ||
      !metadataIndexSmoke.hasManualUpdateButton ||
      metadataIndexSmoke.hasDuplicateWindowsDownload ||
      !metadataIndexSmoke.hasWelcomeWindowsDownload ||
      !/does not search scanned page text or OCR/i.test(metadataIndexSmoke.searchDescription) ||
      metadataIndexSmoke.storeNames.includes('search_index') ||
      !metadataIndexSmoke.storeNames.includes('metadata_index')) {
    throw new Error('Search index is not metadata-only: ' + JSON.stringify(metadataIndexSmoke));
  }

  const preprocessSmoke = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 800;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f5f1e8';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#555';
    ctx.font = '36px sans-serif';
    for (let y = 80; y < 740; y += 65) ctx.fillText('Hebrew OCR preprocessing check', 30, y);
    const before = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const untouched = window.cloneOcrCanvas(canvas);
    const processed = window.preprocessSeforimCanvas(window.cloneOcrCanvas(canvas), 'adaptive');
    const after = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const processedPixels = processed.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let rawUnchanged = true;
    let changedPixels = 0;
    let darkPixels = 0;
    for (let i = 0; i < before.length; i += 4) {
      if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2]) rawUnchanged = false;
      if (before[i] !== processedPixels[i]) changedPixels++;
      if (processedPixels[i] < 180) darkPixels++;
    }
    return {
      rawUnchanged,
      separateFallbackSource: untouched !== canvas && processed !== canvas && processed !== untouched,
      width: canvas.width, height: canvas.height, changedPixels, darkPixels
    };
  });
  console.log('OCR preprocessing smoke result:', JSON.stringify(preprocessSmoke));
  if (!preprocessSmoke.rawUnchanged || !preprocessSmoke.separateFallbackSource ||
      preprocessSmoke.changedPixels < 100 || preprocessSmoke.darkPixels < 100) {
    throw new Error('OCR preprocessing damaged the untouched scan or failed to create a separate adaptive image.');
  }

  // Wait until the service worker has cached the complete artifact and controls this tab.
  await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) throw new Error('Service workers are unavailable in this browser.');
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker did not finish caching the offline bundle within 60 seconds.')), 60000))
    ]);
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 });

  // Turn the browser network off, reload from the service-worker cache, and OCR again.
  await page.context().setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.Tesseract?.createWorker && window.pdfjsLib && window.PDFLib, null, { timeout: 30000 });
  const offlineResult = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500;
    canvas.height = 280;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111';
    ctx.textAlign = 'right';
    ctx.direction = 'rtl';
    ctx.font = 'bold 86px "Noto Sans Hebrew", sans-serif';
    ctx.fillText('שלום עולם', 1430, 175);
    let worker;
    try {
      worker = await Tesseract.createWorker('heb_rivok', 1, {
        langPath: './tessdata',
        workerPath: './vendor/tesseract-worker.min.js',
        corePath: './vendor/tesseract-core',
        gzip: false
      });
      const recognized = await worker.recognize(canvas);
      const text = String(recognized?.data?.text || '');
      return { text, hebrewChars: (text.match(/[\u0590-\u05FF]/g) || []).length };
    } finally {
      if (worker) await worker.terminate();
    }
  });
  console.log('Offline reload OCR result:', JSON.stringify(offlineResult));
  if (offlineResult.hebrewChars < 1) {
    throw new Error('The app reloaded offline, but the cached Hebrew OCR model failed to recognize the smoke sample.');
  }
  console.log('Local Hebrew OCR smoke result:', JSON.stringify(result));
  if (result.hebrewChars < 1) {
    throw new Error('The locally bundled Hebrew OCR worker ran but did not recognize any Hebrew characters in the synthetic smoke sample.');
  }
  if (externalRequests.length) {
    throw new Error('The page requested external runtime assets: ' + externalRequests.join(', '));
  }
  console.log('PASS: PDF.js, PDF-Lib, Tesseract.js, local WASM and local Hebrew model loaded; Hebrew text recognized with no external requests.');
} finally {
  await browser.close();
}
