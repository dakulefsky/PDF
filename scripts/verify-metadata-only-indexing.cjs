const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
async function read(file) { return fs.readFile(path.join(root, file), 'utf8'); }

async function main() {
  const [reader, desktopHtml, browserHtml] = await Promise.all([
    read('reader-app.mjs'), read('desktop/index.html'), read('index.html')
  ]);

  assert.match(reader, /const DB_VERSION = 3;/);
  assert.ok(reader.includes('db.deleteObjectStore(STORE_OCR_CACHE)'));
  assert.ok(!reader.includes('saveChapterOcrCache'));
  assert.ok(!reader.includes('getChapterOcrCacheForSefer'));
  assert.ok(reader.includes("let selectedOcrEngine = 'heb_best'"));
  for (const obsolete of ['indexActiveSeferInBackground', 'indexSearchInput', 'getAllIndexedPages', 'savePageIndexRecord', 'textIndexFingerprint', 'textIndexVersion']) {
    assert.ok(!reader.includes(obsolete), `Obsolete full-text indexing code remains: ${obsolete}`);
  }
  for (const obsolete of ['tabPanelSearch', 'indexSearchInput', 'btnIndexCurrent', 'btnOcrSaveToIndex']) {
    assert.ok(!desktopHtml.includes(obsolete), `Obsolete full-text search control remains: ${obsolete}`);
  }
  assert.ok(!reader.includes('סרוק דף זה ב־OCR'));
  assert.ok(!desktopHtml.includes('id="btnWelcomeDownloadExe"'));
  assert.match(browserHtml, /metadata_index/, 'Browser/PWA metadata-only search must remain intact.');
  assert.ok(!browserHtml.includes('reader-app.mjs'), 'The browser/PWA must remain independent of the desktop reader module.');
  console.log('Metadata-only indexing and removed OCR cache checks passed.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
