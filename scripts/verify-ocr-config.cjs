const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');

async function main() {
  const html = await fs.readFile(path.join(root, 'desktop', 'index.html'), 'utf8');
  const browserHtml = await fs.readFile(path.join(root, 'index.html'), 'utf8');
  const readerApp = await fs.readFile(path.join(root, 'reader-app.mjs'), 'utf8');
  const appSource = html + '\n' + readerApp;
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
    assert.equal(appSource.includes(removed), false, 'removed roshei teivos feature must not return: ' + removed);
  }
  assert.equal((html.match(/data-left-tab=/g) || []).length, 2, 'desktop sidebar should expose only Recents and Bookmarks; search remains metadata-only in the browser app');
  assert.match(browserHtml, /metadata_index/);
  assert.doesNotMatch(browserHtml, /reader-app\.mjs/);
  assert.match(appSource, /'\.\.\/chapter-indexer\.js'/);
  assert.match(appSource, /state\.chapterIndex = savedMeta\.chapterIndex \|\| null/);
  assert.match(appSource, /state\.ocrModelOverride = savedMeta\.ocrModelOverride \|\| null/);
  assert.match(appSource, /ocrModelOverride: state\.ocrModelOverride/);
  assert.match(appSource, /state\.ocrModelOverride = selectedOcrEngine/);
  assert.match(appSource, /ChapterIndexer\.build\(targetPdfDoc/);
  assert.equal((appSource.match(/pdfjsLib\.getDocument\(/g) || []).length, 2);
  assert.equal((appSource.match(/isEvalSupported: false/g) || []).length, 2);
  assert.match(appSource, /scriptingManager: null/);
  assert.match(appSource, /const pdfjsVersion = '6\.5\.438'/);
  assert.match(html, /reader-app\.mjs/);
  assert.ok(packageJson.build.files.includes('reader-app.mjs'));
  assert.match(appSource, /const initializeReader = async \(\) =>/);
  assert.match(appSource, /document\.readyState === 'loading'/);
  assert.match(appSource, /void initializeReader\(\)/);
  assert.match(appSource, /const targetPdfDoc = state\.pdfDoc/);
  assert.match(appSource, /if \(state\.pdfDoc !== targetPdfDoc \|\| state\.seferId !== targetSeferId\) return/);
  assert.match(appSource, /if \(state\.chapterIndexPromise === buildPromise\) state\.chapterIndexPromise = null/);
  assert.match(appSource, /let buildPromise = state\.chapterIndexPromise/);
  assert.match(appSource, /source === 'pdf-outline'/);
  assert.match(appSource, /תוכן מקורי מה־PDF/);
  assert.match(chapterIndexer, /pdfDoc\.getOutline\(\)/);
  assert.doesNotMatch(chapterIndexer, /getTextContent|ocrTexts/);
  assert.match(chapterIndexer, /function headingDepth/);
  assert.match(chapterTests, /Chapter indexing regression checks passed/);

  assert.match(appSource, /grid-cols-2 gap-1/);
  const staticIds = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
  const idSet = new Set(staticIds);
  assert.equal(idSet.size, staticIds.length, 'HTML element IDs must be unique');
  for (const match of appSource.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
    assert.ok(idSet.has(match[1]), 'getElementById references missing HTML element: ' + match[1]);
  }
  for (const match of appSource.matchAll(/\bels\.([A-Za-z_$][\w$]*)/g)) {
    assert.ok(idSet.has(match[1]), 'els proxy references missing HTML element: ' + match[1]);
  }
  for (const match of appSource.matchAll(/querySelector\(['"]#([^'"]+)['"]\)/g)) {
    assert.ok(idSet.has(match[1]), 'querySelector references missing HTML element: ' + match[1]);
  }
  for (const stale of ['pref-tab-btn', 'pref-ocr-card', 'prefTabReading', 'prefTabOcr', 'prefTabDesktop']) {
    assert.equal(appSource.includes(stale), false, 'obsolete settings-panel wiring must stay removed: ' + stale);
  }

  for (const model of ['phist_v2', 'heocr_literature', 'heocr_pointed', 'heb_rivok', 'DictaRashi']) {
    assert.ok(prepare.includes(model + '.traineddata') || prepare.includes(model), 'model must be prepared: ' + model);
    assert.ok(verify.includes(model), 'model must be initialized by offline verification: ' + model);
  }
  assert.equal(packageJson.devDependencies['@tesseract.js-data/eng'], '1.0.0');
  assert.match(prepare, /eng\.traineddata/);
  assert.match(verify, /\['heb', 'eng'\]/);
  assert.match(html, /data-engine="eng_best"/);
  assert.match(html, /data-engine="heb_eng"/);
  assert.match(html, /id="readingContrast"/);
  assert.doesNotMatch(html, /id="(?:ocrContrast|documentOcrContrast|ocrFilter|documentOcrFilter)"/);
  assert.match(appSource, /function applyReadingContrast/);
  assert.match(appSource, /function prepareOcrInput/);
  assert.match(appSource, /modelKey === 'eng_best' \? regions\.reverse\(\)/);
  assert.match(appSource, /300\s*\/\s*72/);
  assert.match(appSource, /cropPixelsAtOne = pagePixelsAtOne \* cropWidthRatio \* cropHeightRatio/);
  assert.match(appSource, /Math\.sqrt\(16000000 \/ Math\.max\(1, cropPixelsAtOne\)\)/);

  // PDF.js continuous viewer, text selection and page overlays.
  assert.match(appSource, /pdfjs-dist\/web\/pdf_viewer\.mjs/);
  assert.match(appSource, /pdfjs-dist\/legacy\/web\/pdf_viewer\.mjs/);
  assert.match(appSource, /typeof viewer\.PDFViewer === 'function'/);
  assert.match(appSource, /window\.pdfjsLib = library;[\s\S]*const viewer = await import\(url\)/, 'the reader must initialize PDF.js before evaluating the viewer');
  assert.match(appSource, /typeof viewer\.PDFLinkService === 'function'/);
  assert.match(appSource, /No compatible PDF\.js viewer module was found/);
  assert.match(appSource, /pdfjs-dist\/web\/pdf_viewer\.css/);
  assert.match(appSource, /pdfjs-dist@6\.5\.438\/web\/pdf_viewer\.css/);
  assert.match(appSource, /legacy\/build\/pdf\.mjs/);
  assert.match(appSource, /legacy\/build\/pdf\.worker\.mjs/);
  assert.match(appSource, /wasmUrl:/);
  assert.match(appSource, /iccUrl:/);
  assert.match(appSource, /isEvalSupported: false/);
  assert.equal(JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'package.json'), 'utf8')).dependencies['pdfjs-dist'], '6.5.438');
  assert.match(appSource, /Continuous scrolling could not load/);
  assert.match(appSource, /id="btnToggleScroll"/);
  assert.match(appSource, /id="continuousScrollContainer"/);
  assert.match(appSource, /function initContinuousPdfViewer/);
  assert.match(appSource, /function renderContinuousPageLayers/);
  assert.match(appSource, /let ocrSelectionGlobalListenersAttached = false/);
  assert.match(appSource, /let highlightGlobalListenersAttached = false/);
  assert.match(appSource, /if \(!highlightGlobalListenersAttached\)/);
  assert.match(appSource, /window\.addEventListener\('touchcancel', finishDrawing\)/);
  assert.match(appSource, /if \(!ocrSelectionGlobalListenersAttached\)/);
  assert.match(appSource, /window\.addEventListener\('mousemove'/);
  assert.match(appSource, /window\.addEventListener\('mouseup'/);
  assert.doesNotMatch(appSource, /ocrCanvas\.addEventListener\('mouseup'/);
  assert.match(appSource, /continuousPdfEventBus\.on\('pagechanging'/);
  assert.match(appSource, /continuousPdfEventBus\.on\('pagerendered'/);
  assert.match(appSource, /continuousPdfEventBus\.on\('textlayerrendered'/);
  assert.match(appSource, /invalidEmbeddedText/);
  assert.match(appSource, /textLayerMode: 1/);
  assert.match(appSource, /maxCanvasPixels: 16 \* 1024 \* 1024/);
  assert.match(appSource, /savedMeta\.readingMode === 'scroll' \|\| savedMeta\.readingMode === 'pages'/);
  assert.match(appSource, /state\.readingMode === 'scroll'/);
  assert.match(appSource, /els\.chavrusaSplitPane\.classList\.toggle\('hidden', scrollMode \|\| !state\.splitViewActive\)/);
  assert.match(appSource, /return isTwoPage \? 0\.92 : 1\.15/);
  assert.match(main, /pendingPdfPath && path\.resolve\(pendingPdfPath\) === normalizedPath/);
  assert.match(main, /openingPdfPath === normalizedPath/);
  assert.match(main, /ipcMain\.on\('desktop:reader-ready'/);
  assert.match(main, /if \(readerReadyHandler\) ipcMain\.removeListener\('desktop:reader-ready', readerReadyHandler\)/);
  assert.match(main, /openPdfPath\(fileToOpen, \{ force: true \}\)/);
  assert.match(main, /openPdfPath\(path\.resolve\(startupPdf\), \{ force: true \}\)/);
  assert.match(main, /Reader state:/);
  assert.ok(main.includes("'\\\\.mjs': 'text/javascript; charset=utf-8'") || main.includes("'.mjs': 'text/javascript; charset=utf-8'"), 'Electron must serve ES modules with the JavaScript MIME type.');
  assert.match(main, /PDF\.js continuous viewer/);
  assert.match(main, /initStage: window\.__readerInitStage/);
  assert.match(appSource, /window\.__readerInitStage = 'reader-ready'/);
  assert.match(main, /Continuous scroll mode did not render the PDF/);
  assert.match(main, /OCR layout detection failed its two-column versus single-column regression test/);

  // Reader zoom, text-layer and source tracking regressions.
  assert.match(appSource, /id="zoomSlider"[^>]*max="600"/);
  assert.match(appSource, /Math\.min\(6, Math\.max\(0\.5/);
  assert.match(appSource, /function isUsableEmbeddedPdfText/);
  assert.match(appSource, /const embeddedTextIsValid = cropRect/);
  assert.match(appSource, /isValidHebrewTextLayer\(embeddedText\) && isUsableEmbeddedPdfText\(embeddedText\)/);
  assert.match(appSource, /function waitForIndexedDbTransaction/);
  assert.match(appSource, /const STORE_OCR_CACHE = 'chapter_ocr_cache'/);
  assert.match(appSource, /deleteObjectStore\(STORE_OCR_CACHE\)/);
  assert.doesNotMatch(appSource, /saveChapterOcrCache|getChapterOcrCacheForSefer/);
  assert.match(appSource, /deleteObjectStore\('search_index'\)/);
  assert.doesNotMatch(appSource, /indexActiveSeferInBackground|indexSearchInput|getAllIndexedPages|savePageIndexRecord|textIndexFingerprint/);
  assert.match(appSource, /await waitForIndexedDbTransaction\(tx\)/);


  assert.match(appSource, /state\.pdfDoc\.fingerprints\?\.\[0\]/);










  assert.match(appSource, /tryWindowsNativeMediaOcr\(hiDpiRawCanvas\)/);
  assert.match(appSource, /A saved reading zoom is intentional/);

  assert.match(appSource, /16000000/);
  assert.match(appSource, /hiDpiRawCanvas/);
  assert.match(appSource, /scoreHebrewOcrCandidate/);
  assert.match(appSource, /function reconstructOcrTextWithWordSpacing/);
  assert.match(appSource, /reconstructOcrTextWithWordSpacing\(result\.data\)/);
  assert.match(appSource, /const centerInsideSelection = centerX >= normX1 && centerX <= normX2/);
  assert.doesNotMatch(appSource, /normX1 - 0\.02/);
  assert.match(appSource, /const sw = ex - sx/);
  assert.doesNotMatch(appSource, /Math\.max\(40, Math\.min/);
  assert.match(appSource, /Full-page OCR has its own explicit button/);
  assert.doesNotMatch(main, /desktop:windows-ocr|OtzarWindowsOcr/);
  assert.doesNotMatch(preload, /windowsOcr/);
  assert.doesNotMatch(workflow, /prepare:native-ocr|setup-dotnet/);
  assert.match(appSource, /detectPdfTypographyProfile/);
  assert.match(appSource, /fallbackModel = 'heb_best'/);
  assert.match(appSource, /use regular Hebrew print \(standard seforim type, circa 1970s\)/);
  assert.match(appSource, /HeOCR Literature v1\.0 — modern Hebrew book print/);
  assert.match(appSource, /let selectedOcrEngine = 'heb_best'/);
  assert.match(html, /data-engine="otzaria_hybrid"[^>]*>אוטומטי/);
  assert.match(html, /data-engine="heb_best"[^>]*>דפוס רגיל \(סגנון שנות ה־70\)/);
  assert.match(html, /data-engine="heocr_phist"[^>]*>HeOCR — דפוס היסטורי/);
  assert.match(html, /<details class="ocr-advanced-models">/);
  assert.match(html, /<footer id="bottomHud"/);
  assert.match(html, /id="pageScrubberLabel"/);
  assert.match(html, /#continuousScrollContainer::-webkit-scrollbar \{ width: 14px; height: 14px; \}/);
  assert.ok(html.indexOf('id="studyToolsBar"') < html.indexOf('<main id="readingStage"'), 'desktop study tools must stay outside the reading surface');
  assert.ok(html.indexOf('id="studyToolsBar"') < html.indexOf('id="bookViewport"'), 'study toolbar must sit above the book viewport');
  assert.match(appSource, /pdfDoc\.getMetadata\(\)/);
  assert.match(appSource, /const sampleCount = Math\.min\(5, totalPages\)/);
  assert.match(appSource, /index \* \(totalPages - 1\) \/ \(sampleCount - 1\)/);
  assert.match(appSource, /for \(const pageNumber of samplePageNumbers\)/);
  assert.match(appSource, /page\.commonObjs\.get/);
  assert.match(appSource, /modelKey: mixedScript \? 'heb_combined' : 'heb_rashi'/);
  assert.match(appSource, /modelKey: 'heocr_pointed'/);
  assert.match(appSource, /Embedded PDF font identifies Rashi script/);
  assert.match(appSource, /const fontScriptText = Object\.entries\(xmpValues \|\| \{\}\)/);
  assert.match(appSource, /rashiHebrewCount >= 12/);
  assert.match(appSource, /rashiHebrewCount \/ Math\.max\(1, sampleHebrew\) >= 0\.12/);
  assert.match(appSource, /Embedded PDF fonts identify both Rashi and standard Hebrew/);
  assert.match(appSource, /const metadataText = \[info\.Subject, info\.Keywords/);
  assert.doesNotMatch(html, /info\.Title, info\.Subject, info\.Author/);
  assert.match(appSource, /Embedded text contains substantial Hebrew vowel marks/);
  assert.match(appSource, /value\.match\(\/\[\\u0591-\\u05AF\\u05B0-\\u05BC\\u05C7\]\/g\)/);
  assert.match(appSource, /state\.pdfOcrProfilePromise/);
  assert.equal(html.includes('id="btnAddBookmark"'), false, 'remove the oversized bookmark toolbar control');
  assert.match(appSource, /id="btnFitWidth" class="text-/);
  assert.match(appSource, /setZoom\(\(pendingZoom \?\? state\.zoom\) \+ 0\.05\)/);
  assert.match(appSource, /setZoom\(\(pendingZoom \?\? state\.zoom\) - 0\.05\)/);
  assert.match(appSource, /id="continuousScrollContainer"/);
  assert.match(appSource, /continuousPdfViewer\.currentScale = Math\.max/);
  assert.match(appSource, /continuousPageSaveTimer/);
  assert.match(appSource, /async function rasterizePage/);
  assert.match(appSource, /canvasContext = bitmap\.getContext/);
  assert.match(appSource, /commitPageSlot\(first[\s\S]*commitPageSlot\(second/);
  assert.match(html, /#bookViewport:not\(\.hidden\) \{ display: flex; align-items: safe center; justify-content: safe center/);
  assert.match(appSource, /detectHebrewOcrColumns/);
  assert.match(appSource, /label: 'right column'/);
  assert.match(appSource, /label: 'left column'/);
  assert.match(appSource, /parts\.map\(part => part\.text\)\.filter\(Boolean\)\.join\('\\n\\n'\)/);
  assert.match(appSource, /for \(let i = 0; i < regions\.length; i\+\+\)/);
  assert.match(appSource, /cropOcrCanvas\(inputCanvas, regions\[i\]\)/);
  assert.match(appSource, /tessedit_pageseg_mode: pageSegMode \|\| \(cropRect \? '6' : '3'\)/);
  assert.match(html, /class="[^"]*\bocr-review-modal\b/);
  assert.match(html, /class="ocr-review-grid"/);
  assert.match(html, /class="ocr-preview-frame hidden"/);
  assert.match(html, /id="ocrCropPreviewBox"/);
  assert.match(html, /id="ocrResultTextarea"/);
  assert.match(html, /class="[^"]*\bocr-review-textarea\b/);
  const previewPosition = html.indexOf('id="ocrCropPreviewBox"');
  const hiddenControlsStart = html.indexOf('<!-- Hidden advanced controls -->');
  const hiddenControlsEnd = html.indexOf('</div>', hiddenControlsStart);
  assert.ok(previewPosition > hiddenControlsEnd, 'OCR source preview must be visible, not nested in hidden advanced controls');
  assert.match(html, /grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/);

  assert.match(appSource, /__desktopTestHooks/);
  assert.match(appSource, /function hasReliableTwoColumnComponents/);
  assert.match(appSource, /hasReliableTwoColumnComponents\(gray, width, height, threshold, cut\)/);
  assert.match(appSource, /right column/);
  assert.match(appSource, /left column/);
  assert.match(appSource, /runPageModel/);
  assert.match(appSource, /let best = await runPageModel\(primaryModel, primaryInput\)/);
  assert.match(appSource, /A book's profile selects one OCR model/);
  assert.doesNotMatch(html, /const fallbackModel = primaryModel/);
  assert.doesNotMatch(html, /rival\.score > best\.score/);
  assert.doesNotMatch(html, /windowsCandidate/);
  assert.match(appSource, /statusSub\.textContent = 'Reading ' \+ regions\[i\]\.label/);
  assert.equal(appSource.includes("text.replace(/([א-ת])[ךםןףץ]([א-ת])/g"), false, 'do not replace final letters with ו');
  assert.equal(appSource.includes("text.replace(/([א-ת])[|lI1]([א-ת])/g"), false, 'do not rewrite ambiguous Latin glyphs');
  assert.doesNotMatch(html, /textord_heavy_nr:\s*['"]1['"]/);
  assert.match(main, /OtzarSeforim-SmokeTests/);
  assert.equal(packageJson.build.win.icon, 'icons/otzar-icon.ico');
  assert.match(packageJson.scripts['prepare:windows-icon'], /prepare-windows-icon/);
  assert.match(workflow, /prepare:windows-icon/);
  assert.match(windowsIconScript, /readUInt32BE\(16\)/);
  assert.match(windowsIconScript, /\[16, 32, 48, 256\]/);
  assert.match(main, /ocrWorker\.recognize\(ocrCanvas\)/);
  assert.match(main, /heocr_literature/);
  assert.match(main, /indexedDB\.open\('OtzarSeforimOfflineDB'\)/);
  assert.doesNotMatch(main, /chapter_ocr_cache/);
  assert.doesNotMatch(main, /search_index/);
  assert.match(main, /__desktop_persistence_smoke__/);
  assert.match(main, /IndexedDB study metadata did not persist/);
  assert.match(main, /forcePageMode: true/);
  assert.match(main, /Snapshot: /);
  assert.match(appSource, /options\.forcePageMode/);
  assert.match(appSource, /forcePageMode: forcePageMode === true/);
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
