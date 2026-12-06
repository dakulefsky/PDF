const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
async function read(file) { return fs.readFile(path.join(root, file), 'utf8'); }

async function main() {
  const [reader, desktopHtml, browserHtml] = await Promise.all([
    read('reader-app.mjs'), read('desktop/index.html'), read('index.html')
  ]);

  assert.match(reader, /const DB_VERSION = 2;/, 'Desktop IndexedDB schema must be upgraded.');
  assert.match(reader, /const STORE_OCR_CACHE = 'chapter_ocr_cache';/, 'OCR may only be retained in the chapter-detection cache.');
  assert.match(reader, /deleteObjectStore\('search_index'\)/, 'Legacy full-text index must be removed on upgrade.');
  assert.match(reader, /async function saveChapterOcrCache/, 'Manual OCR cache writer must exist.');
  assert.match(reader, /async function getChapterOcrCacheForSefer/, 'Contents detection must read the isolated OCR cache.');
  assert.match(reader, /record\.documentFingerprint === fingerprint/, 'Cached OCR must be matched to the exact PDF fingerprint.');
  for (const obsolete of ['indexActiveSeferInBackground', 'indexSearchInput', 'getAllIndexedPages', 'savePageIndexRecord', 'textIndexFingerprint', 'textIndexVersion']) {
    assert.ok(!reader.includes(obsolete), `Obsolete full-text indexing code remains: ${obsolete}`);
  }
  for (const obsolete of ['tabPanelSearch', 'indexSearchInput', 'btnIndexCurrent', 'btnOcrSaveToIndex']) {
    assert.ok(!desktopHtml.includes(obsolete), `Obsolete full-text search control remains: ${obsolete}`);
  }
  assert.match(reader, /סרוק דף זה ב־OCR/, 'Manual OCR-for-contents action must remain available in the contents panel.');
  assert.match(reader, /saveChapterOcrCache\(state\.seferId, state\.seferTitle, state\.currentPage, text, 'ocr'\)/);
  assert.match(browserHtml, /metadata_index/, 'Browser/PWA metadata-only search must remain intact.');
  assert.ok(!browserHtml.includes('reader-app.mjs'), 'The browser/PWA must remain independent of the desktop reader module.');
  console.log('Metadata-only search and contents-only OCR cache checks passed.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
