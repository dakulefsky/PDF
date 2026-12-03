import { chromium } from 'playwright';

const baseUrl = process.env.BASE_URL || 'http://127.0.0.1:4173/';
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
  await page.waitForFunction(() => window.Tesseract?.createWorker && window.pdfjsLib && window.PDFLib, { timeout: 30000 });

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
