const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const requiredFiles = [
  'desktop/vendor/tailwind.css',
  'desktop/vendor/tessdata/heb.traineddata',
  'desktop/vendor/tessdata/eng.traineddata',
  'desktop/vendor/tessdata/heb_rivok.traineddata',
  'desktop/vendor/tessdata/phist_v2.traineddata',
  'desktop/vendor/tessdata/heocr_literature.traineddata',
  'desktop/vendor/tessdata/heocr_pointed.traineddata',
  'desktop/vendor/tessdata/DictaRashi.traineddata',
  'node_modules/pdfjs-dist/legacy/build/pdf.mjs',
  'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
  'node_modules/pdfjs-dist/legacy/web/pdf_viewer.mjs',
  'node_modules/pdfjs-dist/web/pdf_viewer.css',
  'node_modules/pdf-lib/dist/pdf-lib.min.js',
  'node_modules/bidi-js/dist/bidi.mjs',
  'node_modules/tesseract.js/dist/tesseract.min.js',
  'node_modules/tesseract.js/dist/worker.min.js',
  
  'node_modules/@phosphor-icons/web/src/regular/style.css',
  'node_modules/@fontsource/frank-ruhl-libre/400.css',
  'node_modules/@fontsource/heebo/400.css',
  'node_modules/@fontsource/plus-jakarta-sans/latin-400.css',
  'node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-400-normal.woff2',
  'node_modules/@fontsource/newsreader/400.css'
];

async function assertFile(relativePath) {
  const file = path.join(root, relativePath);
  const stat = await fs.stat(file).catch(() => null);
  if (!stat?.isFile() || stat.size === 0) throw new Error(`Required offline asset missing or empty: ${relativePath}`);
}

async function assertDirectory(relativePath) {
  const directory = path.join(root, relativePath);
  const entries = await fs.readdir(directory).catch(() => []);
  if (entries.length === 0) throw new Error(`Required offline asset directory missing or empty: ${relativePath}`);
}

async function main() {
  for (const file of requiredFiles) await assertFile(file);
  for (const directory of [
    'node_modules/pdfjs-dist/cmaps',
    'node_modules/pdfjs-dist/standard_fonts',
    'node_modules/pdfjs-dist/iccs',
    'node_modules/pdfjs-dist/wasm'
  ]) await assertDirectory(directory);

  const coreDir = path.join(root, 'node_modules', 'tesseract.js-core');
  const coreFiles = await fs.readdir(coreDir);
  if (!coreFiles.some((name) => /^tesseract-core.*\.wasm\.js$/.test(name))) {
    throw new Error('Tesseract WebAssembly core JavaScript files are missing.');
  }
  if (!coreFiles.some((name) => /^tesseract-core.*\.wasm$/.test(name))) {
    throw new Error('Tesseract WebAssembly binary files are missing.');
  }

  // PDF.js 6.5 uses bundled WASM image decoders; verify these alongside the offline OCR assets.

  // Initialize each packaged language model from disk; no CDN fallback is permitted.
  const { createWorker } = require('tesseract.js');
  const tessdata = path.join(root, 'desktop', 'vendor', 'tessdata');
  const models = ['heb', 'eng', ['heb', 'eng'], 'heb_rivok', 'phist_v2', 'heocr_literature', 'heocr_pointed', 'DictaRashi', ['heb', 'DictaRashi']];
  for (const languages of models) {
    const worker = await createWorker(languages, 1, {
      langPath: tessdata,
      gzip: false,
      cacheMethod: 'none',
      corePath: coreDir
    });
    await worker.terminate();
    process.stdout.write(`OCR model ready offline: ${Array.isArray(languages) ? languages.join('+') : languages}\n`);
  }

  process.stdout.write('Offline asset verification passed.\n');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
