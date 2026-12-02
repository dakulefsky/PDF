const fs = require('node:fs/promises');
const path = require('node:path');
const { createWorker } = require('tesseract.js');

const root = path.resolve(__dirname, '..');
const tessdata = path.join(root, 'desktop', 'vendor', 'tessdata');
const imagePath = process.argv[2];
const referencePath = process.argv[3];
const modelArg = process.argv.find((arg) => arg.startsWith('--models='));
const models = modelArg
  ? modelArg.slice('--models='.length).split(',').filter(Boolean)
  : ['phist_v2', 'heocr_pointed', 'heb_rivok', 'heb', 'DictaRashi'];

function normalize(text) {
  return String(text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

function editDistance(a, b) {
  const left = Array.from(a);
  const right = Array.from(b);
  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i++) {
    const current = [i];
    for (let j = 1; j <= right.length; j++) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[right.length];
}

function errorRate(reference, hypothesis) {
  const distance = editDistance(reference, hypothesis);
  return reference.length ? (100 * distance / reference.length) : 0;
}

function wordErrorRate(reference, hypothesis) {
  const left = reference.split(/\s+/).filter(Boolean);
  const right = hypothesis.split(/\s+/).filter(Boolean);
  const distance = editDistance(left, right);
  return left.length ? (100 * distance / left.length) : 0;
}

async function main() {
  if (!imagePath || !referencePath) {
    throw new Error('Usage: npm run benchmark:ocr -- path/to/page.png path/to/reference.txt [--models=phist_v2,heb_rivok]');
  }
  const image = path.resolve(imagePath);
  const reference = normalize(await fs.readFile(path.resolve(referencePath), 'utf8'));
  await fs.access(image);
  const rows = [];

  for (const model of models) {
    const modelFile = path.join(tessdata, model + '.traineddata');
    await fs.access(modelFile);
    const worker = await createWorker(model, 1, {
      langPath: tessdata,
      gzip: false,
      cacheMethod: 'none',
      corePath: path.join(root, 'node_modules', 'tesseract.js-core'),
      logger: (message) => {
        if (message.status === 'recognizing text') {
          process.stdout.write('\r' + model + ': ' + Math.round((message.progress || 0) * 100) + '%');
        }
      }
    });
    try {
      const started = Date.now();
      const result = await worker.recognize(image);
      const data = result.data;
      const elapsed = Date.now() - started;
      const output = normalize(data.text);
      const cer = errorRate(reference, output);
      const wer = wordErrorRate(reference, output);
      rows.push({ model, cer, wer, confidence: data.confidence || 0, seconds: elapsed / 1000 });
      process.stdout.write('\n');
      await fs.writeFile(image + '.' + model + '.txt', data.text || '', 'utf8');
    } finally {
      await worker.terminate();
    }
  }

  rows.sort((a, b) => a.cer - b.cer);
  console.log('\nOCR benchmark (lower CER/WER is better)');
  console.table(rows.map((row) => ({
    model: row.model,
    CER: row.cer.toFixed(2) + '%',
    WER: row.wer.toFixed(2) + '%',
    confidence: row.confidence.toFixed(1) + '%',
    seconds: row.seconds.toFixed(1)
  })));
  console.log('Best on this sample: ' + rows[0].model + '. Outputs saved beside the input image.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
