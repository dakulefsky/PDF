const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');

async function main() {
  const html = await fs.readFile(path.join(root, 'index.html'), 'utf8');
  const packageJson = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  const windowsIconScript = await fs.readFile(path.join(root, 'scripts', 'prepare-windows-icon.cjs'), 'utf8');
  const chapterIndexer = await fs.readFile(path.join(root, 'chapter-indexer.js'), 'utf8');
  const chapterTests = await fs.readFile(path.join(root, 'scripts', 'verify-chapter-indexer.cjs'), 'utf8');
  const prepare = await fs.readFile(path.join(root, 'scripts', 'prepare-offline-assets.cjs'), 'utf8');
  const verify = await fs.readFile(path.join(root, 'scripts', 'verify-offline-assets.cjs'), 'utf8');
  const benchmark = await fs.readFile(path.join(root, 'scripts', 'benchmark-ocr.cjs'), 'utf8');
  const main = await fs.readFile(path.join(root, 'desktop', 'main.cjs'), 'utf8');
  const preload = await fs.readFile(path.join(root, 'desktop', 'preload.cjs'), 'utf8');
  const workflow = await fs.readFile(path.join(root, '.github', 'workflows', 'build-windows.yml'), 'utf8');

  // The old roshei teivos / Aramaic lexicon feature is intentionally removed.
  for (const removed of ['TORAH_LEXICON', 'renderLexiconList', 'expandHebrewRosheiTeivosInText', 'tabPanelLexicon', 'btnOcrExpandRosheiTeivos', 'chkCleanRosheiTeivos', 'bookmark-ribbon', 'silkRibbonA', 'silkRibbonB', 'ראשי תיבות', 'Roshei Teivos']) {
    assert.equal(html.includes(removed), false, 'removed roshei teivos feature must not return: ' + removed);
  }
  assert.equal((html.match(/data-left-tab=/g) || []).length, 3, 'sidebar should expose only Recents, Bookmarks, and Search tabs');
  assert.match(html, /'\.\/chapter-indexer\.js'/);
  assert.match(html, /state\.chapterIndex = savedMeta\.chapterIndex \|\| null/);
  assert.match(html, /state\.ocrModelOverride = savedMeta\.ocrModelOverride \|\| null/);
  assert.match(html, /ocrModelOverride: state\.ocrModelOverride/);
  assert.match(html, /state\.ocrModelOverride = selectedOcrEngine/);
  assert.match(html, /ChapterIndexer\.build\(targetPdfDoc/);
  assert.equal((html.match(/pdfjsLib\.getDocument\(/g) || []).length, 2);
  assert.equal((html.match(/isEvalSupported: false/g) || []).length, 2);
  assert.match(html, /scriptingManager: null/);
  assert.match(html, /const pdfjsVersion = '6\.5\.438'/);
  assert.match(html, /const initializeReader = async \(\) =>/);
  assert.match(html, /document\.readyState === 'loading'/);
  assert.match(html, /void initializeReader\(\)/);
  assert.match(html, /const targetPdfDoc = state\.pdfDoc/);
  assert.match(html, /if \(state\.pdfDoc !== targetPdfDoc \|\| state\.seferId !== targetSeferId\) return/);
  assert.match(html, /if \(state\.chapterIndexPromise === buildPromise\) state\.chapterIndexPromise = null/);
  assert.match(html, /let buildPromise = state\.chapterIndexPromise/);
  assert.match(html, /source === 'pdf-outline'/);
  assert.match(html, /זוהו /);
  assert.match(chapterIndexer, /pdfDoc\.getOutline\(\)/);
  assert.match(chapterIndexer, /page\.getTextContent\(\)/);
  assert.match(chapterIndexer, /start \+= 12/);
  assert.match(chapterIndexer, /gap > 42/);
  assert.match(chapterIndexer, /occurrences\.get/);
  assert.match(chapterIndexer, /confidence:/);
  assert.match(chapterIndexer, /const lineSpacing = new Map\(\)/);
  assert.match(chapterIndexer, /const isolated = lineSpacing\.get/);
  assert.match(chapterIndexer, /options\.ocrTexts/);
  assert.match(chapterIndexer, /hasReadableText/);
  assert.match(chapterIndexer, /function headingDepth/);
  assert.match(html, /ocrTexts,/);
  assert.match(chapterTests, /Chapter indexing regression checks passed/);

  assert.match(html, /grid-cols-3 gap-1/);
  const staticIds = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
  const idSet = new Set(staticIds);
  assert.equal(idSet.size, staticIds.length, 'HTML element IDs must be unique');
  for (const match of html.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
    assert.ok(idSet.has(match[1]), 'getElementById references missing HTML element: ' + match[1]);
  }
  for (const match of html.matchAll(/\bels\.([A-Za-z_$][\w$]*)/g)) {
    assert.ok(idSet.has(match[1]), 'els proxy references missing HTML element: ' + match[1]);
  }
  for (const match of html.matchAll(/querySelector\(['"]#([^'"]+)['"]\)/g)) {
    assert.ok(idSet.has(match[1]), 'querySelector references missing HTML element: ' + match[1]);
  }
  for (const stale of ['pref-tab-btn', 'pref-ocr-card', 'prefTabReading', 'prefTabOcr', 'prefTabDesktop']) {
    assert.equal(html.includes(stale), false, 'obsolete settings-panel wiring must stay removed: ' + stale);
  }

  for (const model of ['phist_v2', 'heocr_literature', 'heocr_pointed', 'heb_rivok', 'DictaRashi']) {
    assert.ok(prepare.includes(model + '.traineddata') || prepare.includes(model), 'model must be prepared: ' + model);
    assert.ok(verify.includes(model), 'model must be initialized by offline verification: ' + model);
  }
  assert.match(html, /300\s*\/\s*72/);
  assert.match(html, /cropPixelsAtOne = pagePixelsAtOne \* cropWidthRatio \* cropHeightRatio/);
  assert.match(html, /Math\.sqrt\(16000000 \/ Math\.max\(1, cropPixelsAtOne\)\)/);

  // PDF.js continuous viewer, text selection and page overlays.
  assert.match(html, /pdfjs-dist\/legacy\/web\/pdf_viewer\.mjs/);
  assert.match(html, /pdfjs-dist\/web\/pdf_viewer\.css/);
  assert.match(html, /pdfjs-dist@6\.5\.438\/web\/pdf_viewer\.css/);
  assert.match(html, /legacy\/build\/pdf\.mjs/);
  assert.match(html, /legacy\/build\/pdf\.worker\.mjs/);
  assert.match(html, /wasmUrl:/);
  assert.match(html, /iccUrl:/);
  assert.match(html, /isEvalSupported: false/);
  assert.equal(JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'package.json'), 'utf8')).dependencies['pdfjs-dist'], '6.5.438');
  assert.match(html, /Continuous scrolling could not load/);
  assert.match(html, /id="btnToggleScroll"/);
  assert.match(html, /id="continuousScrollContainer"/);
  assert.match(html, /function initContinuousPdfViewer/);
  assert.match(html, /function renderContinuousPageLayers/);
  assert.match(html, /let ocrSelectionGlobalListenersAttached = false/);
  assert.match(html, /let highlightGlobalListenersAttached = false/);
  assert.match(html, /if \(!highlightGlobalListenersAttached\)/);
  assert.match(html, /window\.addEventListener\('touchcancel', finishDrawing\)/);
  assert.match(html, /if \(!ocrSelectionGlobalListenersAttached\)/);
  assert.match(html, /window\.addEventListener\('mousemove'/);
  assert.match(html, /window\.addEventListener\('mouseup'/);
  assert.doesNotMatch(html, /ocrCanvas\.addEventListener\('mouseup'/);
  assert.match(html, /continuousPdfEventBus\.on\('pagechanging'/);
  assert.match(html, /continuousPdfEventBus\.on\('pagerendered'/);
  assert.match(html, /continuousPdfEventBus\.on\('textlayerrendered'/);
  assert.match(html, /invalidEmbeddedText/);
  assert.match(html, /textLayerMode: 1/);
  assert.match(html, /maxCanvasPixels: 16 \* 1024 \* 1024/);
  assert.match(html, /savedMeta\.readingMode === 'scroll' \|\| savedMeta\.readingMode === 'pages'/);
  assert.match(html, /state\.readingMode === 'scroll'/);
  assert.match(html, /els\.chavrusaSplitPane\.classList\.toggle\('hidden', scrollMode \|\| !state\.splitViewActive\)/);
  assert.match(html, /state\.readingMode === 'scroll' \? 1\.15/);
  assert.match(main, /pendingPdfPath && path\.resolve\(pendingPdfPath\) === normalizedPath/);
  assert.match(main, /openingPdfPath === normalizedPath/);
  assert.match(main, /ipcMain\.on\('desktop:reader-ready'/);
  assert.match(main, /if \(readerReadyHandler\) ipcMain\.removeListener\('desktop:reader-ready', readerReadyHandler\)/);
  assert.match(main, /openPdfPath\(fileToOpen, \{ force: true \}\)/);
  assert.match(main, /openPdfPath\(path\.resolve\(startupPdf\), \{ force: true \}\)/);
  assert.match(main, /Reader state:/);
  assert.match(main, /PDF\.js continuous viewer/);
  assert.match(main, /initStage: window\.__readerInitStage/);
  assert.match(html, /window\.__readerInitStage = 'reader-ready'/);
  assert.match(main, /Continuous scroll mode did not render the PDF/);
  assert.match(main, /OCR layout detection failed its two-column versus single-column regression test/);

  // Reader zoom, text-layer and source tracking regressions.
  assert.match(html, /id="zoomSlider"[^>]*max="600"/);
  assert.match(html, /Math\.min\(6, Math\.max\(0\.5/);
  assert.match(html, /function isUsableEmbeddedPdfText/);
  assert.match(html, /const embeddedTextIsValid = cropRect/);
  assert.match(html, /isValidHebrewTextLayer\(embeddedText\) && isUsableEmbeddedPdfText\(embeddedText\)/);
  assert.match(html, /function waitForIndexedDbTransaction/);
  assert.match(html, /await waitForIndexedDbTransaction\(tx\)/);
  assert.match(html, /function getPageIndexRecordsForSefer/);
  assert.match(html, /function clearPageIndexRecordsForSefer/);
  assert.match(html, /targetPdfDoc\.fingerprints\?\.\[0\]/);
  assert.match(html, /indexIsComplete/);
  assert.match(html, /documentFingerprint: recordFingerprint/);
  assert.match(html, /const preserveOcr = source !== 'ocr'/);
  assert.match(html, /preserveOcrFingerprint/);
  assert.match(html, /clearPageIndexRecordsForSefer\(targetSeferId, targetFingerprint\)/);
  assert.match(html, /savePageIndexRecord\(state\.seferId, state\.seferTitle, targetPage, txt, 'ocr'\)/);
  assert.match(html, /indexVersion: 2/);
  assert.match(html, /const maxToIndex = state\.totalPages/);
  assert.match(html, /'no-usable-text-layer'/);
  assert.match(html, /'pdf-text-layer'/);
  assert.match(html, /savePageIndexRecord\(state\.seferId, state\.seferTitle, state\.currentPage, text, 'ocr'\)/);
  assert.match(html, /tryWindowsNativeMediaOcr\(hiDpiRawCanvas\)/);
  assert.match(html, /A saved reading zoom is intentional/);

  assert.match(html, /16000000/);
  assert.match(html, /hiDpiRawCanvas/);
  assert.match(html, /scoreHebrewOcrCandidate/);
  assert.doesNotMatch(main, /desktop:windows-ocr|OtzarWindowsOcr/);
  assert.doesNotMatch(preload, /windowsOcr/);
  assert.doesNotMatch(workflow, /prepare:native-ocr|setup-dotnet/);
  assert.match(html, /detectPdfTypographyProfile/);
  assert.match(html, /fallbackModel = window\.desktopAPI \? 'heocr_literature' : 'heb_best'/);
  assert.match(html, /HeOCR Literature v1\.0 — modern Hebrew book print/);
  assert.match(html, /pdfDoc\.getMetadata\(\)/);
  assert.match(html, /const sampleCount = Math\.min\(5, totalPages\)/);
  assert.match(html, /index \* \(totalPages - 1\) \/ \(sampleCount - 1\)/);
  assert.match(html, /for \(const pageNumber of samplePageNumbers\)/);
  assert.match(html, /page\.commonObjs\.get/);
  assert.match(html, /modelKey: mixedScript \? 'heb_combined' : 'heb_rashi'/);
  assert.match(html, /modelKey: 'heocr_pointed'/);
  assert.match(html, /Embedded PDF font identifies Rashi script/);
  assert.match(html, /Embedded PDF fonts identify both Rashi and standard Hebrew/);
  assert.match(html, /const metadataText = \[info\.Subject, info\.Keywords/);
  assert.doesNotMatch(html, /info\.Title, info\.Subject, info\.Author/);
  assert.match(html, /Embedded text contains substantial Hebrew vowel marks/);
  assert.match(html, /value\.match\(\/\[\\u0591-\\u05AF\\u05B0-\\u05BC\\u05C7\]\/g\)/);
  assert.match(html, /state\.pdfOcrProfilePromise/);
  assert.equal(html.includes('id="btnAddBookmark"'), false, 'remove the oversized bookmark toolbar control');
  assert.match(html, /id="btnFitWidth" class="text-/);
  assert.match(html, /setZoom\(state\.zoom \+ 0\.05\)/);
  assert.match(html, /setZoom\(state\.zoom - 0\.05\)/);
  assert.match(html, /id="continuousScrollContainer"/);
  assert.match(html, /continuousPdfViewer\.currentScale = Math\.max/);
  assert.match(html, /continuousPageSaveTimer/);
  assert.match(html, /detectHebrewOcrColumns/);
  assert.match(html, /function hasReliableTwoColumnComponents/);
  assert.match(html, /hasReliableTwoColumnComponents\(gray, width, height, threshold, cut\)/);
  assert.match(html, /right column/);
  assert.match(html, /left column/);
  assert.match(html, /runPageModel/);
  assert.match(html, /let best = await runPageModel\(primaryModel, primaryInput\)/);
  assert.match(html, /A book's profile selects one OCR model/);
  assert.doesNotMatch(html, /const fallbackModel = primaryModel/);
  assert.doesNotMatch(html, /rival\.score > best\.score/);
  assert.doesNotMatch(html, /windowsCandidate/);
  assert.match(html, /statusSub\.textContent = 'Reading ' \+ regions\[i\]\.label/);
  assert.equal(html.includes("text.replace(/([א-ת])[ךםןףץ]([א-ת])/g"), false, 'do not replace final letters with ו');
  assert.equal(html.includes("text.replace(/([א-ת])[|lI1]([א-ת])/g"), false, 'do not rewrite ambiguous Latin glyphs');
  assert.doesNotMatch(html, /textord_heavy_nr:\s*['"]1['"]/);
  assert.match(main, /OtzarSeforim-SmokeTests/);
  assert.equal(packageJson.build.win.icon, 'icons/otzar-icon.ico');
  assert.match(packageJson.scripts['prepare:windows-icon'], /prepare-windows-icon/);
  assert.match(workflow, /prepare:windows-icon/);
  assert.match(windowsIconScript, /readUInt32BE\(16\)/);
  assert.match(windowsIconScript, /otzar-icon-512\.png/);
  assert.match(main, /ocrWorker\.recognize\(ocrCanvas\)/);
  assert.match(main, /heocr_literature/);
  assert.match(main, /indexedDB\.open\('OtzarSeforimOfflineDB', 1\)/);
  assert.match(main, /__desktop_persistence_smoke__/);
  assert.match(main, /IndexedDB study metadata did not persist/);
  assert.match(main, /forcePageMode: true/);
  assert.match(main, /Snapshot: /);
  assert.match(html, /options\.forcePageMode/);
  assert.match(html, /forcePageMode: forcePageMode === true/);
  assert.match(benchmark, /wordDistance/);
  assert.match(benchmark, /--manifest=/);
  assert.match(benchmark, /aggregate error counts/);
  assert.match(benchmark, /sampleResults/);
  assert.match(benchmark, /for \(const sample of samples\)/);
  assert.match(benchmark, /corePath/);

  console.log('OCR pipeline configuration checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
