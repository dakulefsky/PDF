const fs = require('node:fs/promises');
const path = require('node:path');
const { createWorker } = require('tesseract.js');

const root = path.resolve(__dirname, '..');
const tessdata = path.join(root, 'desktop', 'vendor', 'tessdata');
const modelArg = process.argv.find((arg) => arg.startsWith('--models='));
const manifestArg = process.argv.find((arg) => arg.startsWith('--manifest='));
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

function wordDistance(reference, hypothesis) {
  return editDistance(
    reference.split(/\s+/).filter(Boolean),
    hypothesis.split(/\s+/).filter(Boolean)
  );
}

async function loadSamples() {
  if (manifestArg) {
    const manifestPath = path.resolve(manifestArg.slice('--manifest='.length));
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    if (!Array.isArray(manifest) || manifest.length === 0) {
      throw new Error('OCR benchmark manifest must be a non-empty JSON array.');
    }
    const base = path.dirname(manifestPath);
    return Promise.all(manifest.map(async (item, index) => {
      if (!item || typeof item.image !== 'string' || typeof item.reference !== 'string') {
        throw new Error('Manifest entry ' + index + ' must contain image and reference paths.');
      }
      const image = path.resolve(base, item.image);
      const referencePath = path.resolve(base, item.reference);
      await fs.access(image);
      const reference = normalize(await fs.readFile(referencePath, 'utf8'));
      if (!reference) throw new Error('Empty reference text for ' + item.image);
      return { name: item.name || path.basename(item.image), image, reference };
    }));
  }

  const imagePath = process.argv[2];
  const referencePath = process.argv[3];
  if (!imagePath || !referencePath) {
    throw new Error(
      'Usage: npm run benchmark:ocr -- image.png reference.txt [--models=phist_v2,heb_rivok]\n' +
      '   or: npm run benchmark:ocr -- --manifest=sefer-pages.json [--models=phist_v2,heb_rivok]'
    );
  }
  const image = path.resolve(imagePath);
  await fs.access(image);
  const reference = normalize(await fs.readFile(path.resolve(referencePath), 'utf8'));
  if (!reference) throw new Error('Reference text is empty.');
  return [{ name: path.basename(image), image, reference }];
}

async function main() {
  const samples = await loadSamples();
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

    let characterErrors = 0;
    let referenceCharacters = 0;
    let wordErrors = 0;
    let referenceWords = 0;
    let confidenceTotal = 0;
    let elapsedTotal = 0;
    const sampleResults = [];

    try {
      for (const sample of samples) {
        const started = Date.now();
        const result = await worker.recognize(sample.image);
        const elapsed = Date.now() - started;
        const hypothesis = normalize(result.data.text);
        const charCount = Array.from(sample.reference).length;
        const wordCount = sample.reference.split(/\s+/).filter(Boolean).length;
        const charErrorCount = editDistance(sample.reference, hypothesis);
        const wordErrorCount = wordDistance(sample.reference, hypothesis);

        characterErrors += charErrorCount;
        referenceCharacters += charCount;
        wordErrors += wordErrorCount;
        referenceWords += wordCount;
        confidenceTotal += Number(result.data.confidence) || 0;
        elapsedTotal += elapsed;
        sampleResults.push({
          sample: sample.name,
          CER: (100 * charErrorCount / Math.max(1, charCount)).toFixed(2) + '%',
          WER: (100 * wordErrorCount / Math.max(1, wordCount)).toFixed(2) + '%',
          confidence: (Number(result.data.confidence) || 0).toFixed(1) + '%',
          seconds: (elapsed / 1000).toFixed(1)
        });
        const safeName = sample.name.replace(/[^a-zA-Z0-9._-]+/g, '_');
        await fs.writeFile(sample.image + '.' + model + '.' + safeName + '.txt', result.data.text || '', 'utf8');
      }
    } finally {
      await worker.terminate();
    }

    rows.push({
      model,
      CER: 100 * characterErrors / Math.max(1, referenceCharacters),
      WER: 100 * wordErrors / Math.max(1, referenceWords),
      confidence: confidenceTotal / samples.length,
      seconds: elapsedTotal / 1000,
      sampleResults
    });
  }

  rows.sort((a, b) => a.CER - b.CER);
  console.log('\nOCR benchmark across ' + samples.length + ' sample(s) — lower CER/WER is better');
  console.table(rows.map((row) => ({
    model: row.model,
    CER: row.CER.toFixed(2) + '%',
    WER: row.WER.toFixed(2) + '%',
    confidence: row.confidence.toFixed(1) + '%',
    seconds: row.seconds.toFixed(1)
  })));
  for (const row of rows) {
    console.log('\n' + row.model + ' — per-page results');
    console.table(row.sampleResults);
  }
  console.log('\nBest aggregate CER on this corpus: ' + rows[0].model);
  console.log('Reference: CER/WER are aggregate error counts divided by aggregate reference character/word counts.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
