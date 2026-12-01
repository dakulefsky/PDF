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

  // Rivok Labs v2.0 model: Apache-2.0, pinned by its published SHA-256.
  await download(
    'https://raw.githubusercontent.com/RivoksLab/tesseract-heb-rivok/v2.0/tessdata/heb_rivok.traineddata',
    path.join(tessdataDir, 'heb_rivok.traineddata'),
    { sha256: '09ef1830f3393c590791abf9c18deca14450c8e5d3b556249d63b0183cf7a426' }
  );

  // The Rashi model is the fast model already used by the browser edition.
  await download(
    'https://raw.githubusercontent.com/AvtechScientific/Rashi-Script-Tesseract/master/heb_rashi.traineddata',
    path.join(tessdataDir, 'heb_rashi.traineddata'),
    { minBytes: 2 * 1024 * 1024 }
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
