const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const tessdataDir = path.join(root, 'desktop', 'vendor', 'tessdata');

async function download(url, destination, { sha256, minBytes = 1024 * 1024 } = {}) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < minBytes) throw new Error(`Downloaded file is unexpectedly small (${bytes.length} bytes): ${url}`);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  if (sha256 && digest !== sha256) throw new Error(`SHA-256 mismatch for ${url}: ${digest}`);
  await fs.writeFile(destination, bytes);
  process.stdout.write(`Prepared ${path.basename(destination)} (${(bytes.length / 1024 / 1024).toFixed(1)} MB) ${digest}\n`);
}

async function main() {
  await fs.mkdir(tessdataDir, { recursive: true });

  // Tesseract.js' official Hebrew best-int model, installed from the pinned npm dependency.
  const hebGzip = path.join(root, 'node_modules', '@tesseract.js-data', 'heb', '4.0.0_best_int', 'heb.traineddata.gz');
  const hebCompressed = await fs.readFile(hebGzip);
  const heb = zlib.gunzipSync(hebCompressed);
  await fs.writeFile(path.join(tessdataDir, 'heb.traineddata'), heb);
  process.stdout.write(`Prepared heb.traineddata (${(heb.length / 1024 / 1024).toFixed(1)} MB) from @tesseract.js-data/heb\n`);

  const engGzip = path.join(root, 'node_modules', '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz');
  const eng = zlib.gunzipSync(await fs.readFile(engGzip));
  await fs.writeFile(path.join(tessdataDir, 'eng.traineddata'), eng);
  process.stdout.write('Prepared eng.traineddata from @tesseract.js-data/eng\n');

  // Rivok Labs v2.0 model: Apache-2.0, pinned by its published SHA-256.
  await download(
    'https://raw.githubusercontent.com/RivoksLab/tesseract-heb-rivok/v2.0/tessdata/heb_rivok.traineddata',
    path.join(tessdataDir, 'heb_rivok.traineddata'),
    { sha256: '09ef1830f3393c590791abf9c18deca14450c8e5d3b556249d63b0183cf7a426' }
  );

  // HeOCR P-hist v1.1: measured Tesseract 5 fine-tune for historical unpointed Hebrew print.
  // Apache-2.0; SHA-256 published by HeOCR.
  await download(
    'https://huggingface.co/HeOCR/heocr-p-hist-measured/resolve/v1.1/phist_v2.traineddata',
    path.join(tessdataDir, 'phist_v2.traineddata'),
    { sha256: 'd30f49a830390e90177240b55515c3ba4cd2646250dc34799bc2b4963f3fddd8', minBytes: 1024 * 1024 }
  );

  // HeOCR Literature v1.0: specialist model for modern unpointed Hebrew book/literary print.
  // Apache-2.0; SHA-256 published by HeOCR.
  await download(
    'https://huggingface.co/HeOCR/heocr-literature-measured/resolve/v1.0/heocr_literature.traineddata',
    path.join(tessdataDir, 'heocr_literature.traineddata'),
    { sha256: '98e460d2b7de924371d94dccd16e6b6803537b31892e3830979c97ddb7d58c50', minBytes: 1024 * 1024 }
  );

  // HeOCR pointed v1.0: specialist model for printed Hebrew with niqqud.
  // Apache-2.0; SHA-256 published by HeOCR.
  await download(
    'https://huggingface.co/HeOCR/heocr-pointed-measured/resolve/v1.0/heocr_pointed.traineddata',
    path.join(tessdataDir, 'heocr_pointed.traineddata'),
    { sha256: '55440680250a183c875211ae18d5b502cccfe761ef3fbd9121a1fda236418bdb', minBytes: 1024 * 1024 }
  );

  // DictaRashi is the current high-accuracy Rashi-script model (CC BY-NC 4.0).
  // Pin the source commit and verify the model checksum from the upstream SHA256SUMS.
  await download(
    'https://raw.githubusercontent.com/Dicta-Israel-Center-for-Text-Analysis/dicta_ocr/fc3b92ca07a8703b2726a63600afc71d8ba2525d/models/DictaRashi.traineddata',
    path.join(tessdataDir, 'DictaRashi.traineddata'),
    { sha256: '2ae365e2e434fe91ec71180a13fa29cb2922abd01c651870afe704397eba5e7a' }
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
