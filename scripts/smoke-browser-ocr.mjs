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
