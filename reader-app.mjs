// Load the exact same patched PDF.js release and matching viewer/worker in desktop and browser builds.
        const pdfjsVersion = '6.5.438';
        window.__readerInitStage = 'loading-pdfjs-modules';
        const pdfjsBase = window.desktopAPI
            ? new URL('./node_modules/pdfjs-dist/legacy/build/pdf.mjs', import.meta.url).href
            : `https://unpkg.com/pdfjs-dist@${pdfjsVersion}/legacy/build/pdf.mjs`;
        // Use the modern viewer build first (matching the bundled viewer CSS); some legacy
        // distributions expose an incomplete viewer namespace even though the module imports.
        const pdfjsViewerBase = window.desktopAPI
            ? new URL('./node_modules/pdfjs-dist/web/pdf_viewer.mjs', import.meta.url).href
            : `https://unpkg.com/pdfjs-dist@${pdfjsVersion}/web/pdf_viewer.mjs`;
        const pdfjsLegacyViewerBase = window.desktopAPI
            ? new URL('./node_modules/pdfjs-dist/legacy/web/pdf_viewer.mjs', import.meta.url).href
            : `https://unpkg.com/pdfjs-dist@${pdfjsVersion}/legacy/web/pdf_viewer.mjs`;
        const { pdfjsLib, pdfjsViewer } = await (async () => {
            const library = await import(pdfjsBase);
            // Both viewer builds read this global during module evaluation.
            window.pdfjsLib = library;
            const diagnostics = [];
            for (const url of [pdfjsViewerBase, pdfjsLegacyViewerBase]) {
                try {
                    const viewer = await import(url);
                    if (typeof viewer.PDFViewer === 'function'
                        && typeof viewer.EventBus === 'function'
                        && typeof viewer.PDFLinkService === 'function') {
                        return { pdfjsLib: library, pdfjsViewer: viewer };
                    }
                    diagnostics.push(url + ' exports: ' + Object.keys(viewer).sort().join(', '));
                } catch (error) {
                    diagnostics.push(url + ' failed: ' + (error?.message || String(error)));
                }
            }
            throw new Error('No compatible PDF.js viewer module was found. ' + diagnostics.join(' | '));
        })().catch(error => {
            window.__readerInitStage = 'pdfjs-module-load-failed';
            window.__readerInitError = error?.stack || error?.message || String(error);
            console.error('PDF.js startup failed:', error);
            throw error;
        });
        window.pdfjsViewer = pdfjsViewer;
        window.__readerInitStage = 'pdfjs-modules-loaded';
        pdfjsLib.GlobalWorkerOptions.workerSrc = window.desktopAPI
            ? new URL('./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).href
            : `https://unpkg.com/pdfjs-dist@${pdfjsVersion}/legacy/build/pdf.worker.mjs`;
        // Keep CMaps, fonts, ICC profiles and image-decoder WASM local in the installed app.
        const pdfResourceOptions = window.desktopAPI ? {
            cMapUrl: new URL('./node_modules/pdfjs-dist/cmaps/', import.meta.url).href,
            cMapPacked: true,
            standardFontDataUrl: new URL('./node_modules/pdfjs-dist/standard_fonts/', import.meta.url).href,
            iccUrl: new URL('./node_modules/pdfjs-dist/iccs/', import.meta.url).href,
            wasmUrl: new URL('./node_modules/pdfjs-dist/wasm/', import.meta.url).href
        } : {
            cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsVersion}/cmaps/`,
            cMapPacked: true,
            standardFontDataUrl: `https://unpkg.com/pdfjs-dist@${pdfjsVersion}/standard_fonts/`,
            iccUrl: `https://unpkg.com/pdfjs-dist@${pdfjsVersion}/iccs/`,
            wasmUrl: `https://unpkg.com/pdfjs-dist@${pdfjsVersion}/wasm/`
        };

        // =========================================================================
        // 1. GLOBAL PREFERENCES & READER STATE
        // =========================================================================
        const PREFS_STORAGE_KEY = 'otzar_seforim_prefs_v1';

        function loadSavedPreferences() {
            try {
                const raw = localStorage.getItem(PREFS_STORAGE_KEY);
                return raw ? JSON.parse(raw) : {};
            } catch (e) {
                return {};
            }
        }

        const savedPrefs = loadSavedPreferences();

        const state = {
            pdfDoc: null,
            rawPdfBytes: null,
            seferId: null,
            contentId: null,
            seferTitle: '',
            chapterIndex: null,
            chapterIndexPromise: null,
            ocrModelOverride: null,
            pdfOcrProfile: null,
            pdfOcrProfilePromise: null,
            totalPages: 1,
            currentPage: 1,
            previousJumpPage: null,
            spreadMode: savedPrefs.spreadMode || 1,
            readingMode: savedPrefs.readingMode === 'scroll' ? 'scroll' : 'pages',
            isRTL: savedPrefs.isRTL !== undefined ? savedPrefs.isRTL : true,
            zoom: 1.0,
            panX: 0,
            panY: 0,
            isPanning: false,
            isPinching: false,
            isRendering: false,
            activeTool: 'read',
            highlightColor: 'rgba(251, 191, 36, 0.38)',
            highlightTint: ['#fbbf24', '#34d399', '#60a5fa', '#f472b6'].includes(savedPrefs.highlightTint) ? savedPrefs.highlightTint : '#fbbf24',
            highlightDensity: Math.max(10, Math.min(90, Number(savedPrefs.highlightDensity) || 38)),
            highlightSequence: 0,
            pageTurnSensitivity: savedPrefs.pageTurnSensitivity === 'careful' ? 'careful' : 'responsive',
            bookmarks: [],
            haaros: [],
            highlights: {},
            dafStartOffset: 0,
            trimMargins: false,
            paperTone: savedPrefs.paperTone || 'none',
            readingContrast: 100,
            autoHideSidebar: Boolean(savedPrefs.autoHideSidebar),
            leftSidebarOpen: savedPrefs.leftSidebarOpen !== false,
            rightSidebarOpen: savedPrefs.rightSidebarOpen === true,
            notesFilter: 'page',
            pendingPinCoords: null,
            editingNoteId: null,
            folderFiles: [],
            openTabs: [],
            splitViewActive: false,
            splitSeferId: null,
            splitPdfDoc: null,
            splitCurrentPage: 1,
            splitTotalPages: 1
        };

        function savePreferences() {
            try {
                localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
                    spreadMode: state.spreadMode,
                    readingMode: state.readingMode,
                    isRTL: state.isRTL,
                    paperTone: state.paperTone,
                    autoHideSidebar: state.autoHideSidebar,
                    leftSidebarOpen: state.leftSidebarOpen,
                    rightSidebarOpen: state.rightSidebarOpen,
                    highlightTint: state.highlightTint,
                    highlightDensity: state.highlightDensity,
                    pageTurnSensitivity: state.pageTurnSensitivity,
                    defaultOcrEngine: 'heb_best'
                }));
            } catch (e) {}
        }

        // =========================================================================
        // 1B. CORE HELPERS: GEMATRIA DAF FORMATTER, DOM CACHE, PAPER TONE & INDEXEDDB
        // =========================================================================
        const els = new Proxy({}, {
            get(_, prop) {
                return document.getElementById(String(prop));
            }
        });

        function updateSidebarUI() {
            for (const side of ['left', 'right']) {
                const open = state[side + 'SidebarOpen'];
                const sidebar = els[side + 'Sidebar'];
                const button = els['btnToggle' + (side === 'left' ? 'Left' : 'Right') + 'Sidebar'];
                sidebar.classList.toggle('collapsed', !open);
                button.setAttribute('aria-expanded', String(open));
                button.setAttribute('aria-controls', sidebar.id);
                button.title = (open ? 'Hide ' : 'Show ') + (side === 'left' ? 'Library' : 'Notes');
            }
            if (state.readingMode === 'scroll') requestAnimationFrame(() => continuousPdfViewer?.update());
        }

        function setSidebarOpen(side, open) {
            state[side + 'SidebarOpen'] = open;
            updateSidebarUI();
            savePreferences();
        }

        function escapeHtml(str) {
            return String(str || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }

        function showToast(msg) {
            const container = document.getElementById('toastContainer');
            if (!container) return;
            const el = document.createElement('div');
            el.className = 'px-3.5 py-2 rounded-xl bg-stone-900/95 text-white text-xs font-medium shadow-lg backdrop-blur-md transition-opacity duration-200';
            el.textContent = msg;
            container.appendChild(el);
            setTimeout(() => {
                el.style.opacity = '0';
                setTimeout(() => el.remove(), 220);
            }, 2400);
        }

        function numberToHebrewGematria(num) {
            let n = Math.floor(Number(num) || 0);
            if (n <= 0) return '';
            const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
            const tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
            const hundreds = ['', 'ק', 'ר', 'ש', 'ת'];
            let out = '';
            while (n >= 400) { out += 'ת'; n -= 400; }
            if (n >= 100) { out += hundreds[Math.floor(n / 100)]; n %= 100; }
            if (n === 15) { out += 'טו'; n = 0; }
            else if (n === 16) { out += 'טז'; n = 0; }
            else {
                if (n >= 10) { out += tens[Math.floor(n / 10)]; n %= 10; }
                if (n > 0) { out += ones[n]; }
            }
            return out;
        }

        function pageToDafLabel(pageNum) {
            const adjusted = Math.max(1, pageNum - (state.dafStartOffset || 0));
            const dafNum = Math.floor((adjusted - 1) / 2) + 2;
            const isAmudBet = (adjusted % 2) === 0;
            return `דף ${numberToHebrewGematria(dafNum)}${isAmudBet ? ':' : '.'}`;
        }

        function parseHebrewGematriaInput(raw) {
            if (!raw) return null;
            const trimmed = raw.trim();
            if (/^\d+$/.test(trimmed)) {
                return Math.max(1, Math.min(state.totalPages || 1, parseInt(trimmed, 10)));
            }
            const isAmudBet = trimmed.includes(':') || /ע["״']?ב/.test(trimmed);
            const cleanLetters = trimmed.replace(/[^א-ת]/g, '');
            if (!cleanLetters) return null;
            const map = {
                'א': 1, 'ב': 2, 'ג': 3, 'ד': 4, 'ה': 5, 'ו': 6, 'ז': 7, 'ח': 8, 'ט': 9,
                'י': 10, 'כ': 20, 'ך': 20, 'ל': 30, 'מ': 40, 'ם': 40, 'נ': 50, 'ן': 50,
                'ס': 60, 'ע': 70, 'פ': 80, 'ף': 80, 'צ': 90, 'ץ': 90, 'ק': 100, 'ר': 200, 'ש': 300, 'ת': 400
            };
            let dafVal = 0;
            for (const ch of cleanLetters) dafVal += (map[ch] || 0);
            if (dafVal < 2) dafVal = 2;
            const amudIndex = (dafVal - 2) * 2 + (isAmudBet ? 2 : 1);
            return Math.max(1, Math.min(state.totalPages || 1, amudIndex + (state.dafStartOffset || 0)));
        }

        function applyReadingContrast(value) {
            const percent = Math.max(100, Math.min(300, Number(value) || 100));
            state.readingContrast = percent;
            const strength = percent / 100;
            // Preserve bright paper while darkening washed-out ink. CSS only:
            // raw PDF canvases and OCR/export pixels are never modified.
            const whitePoint = 255 - (strength - 1) * 17.5;
            const brightness = (127.5 + 127.5 / strength) / whitePoint;
            document.documentElement.style.setProperty('--reading-contrast', percent === 100
                ? 'none' : `brightness(${brightness}) contrast(${strength})`);
            els.readingContrast.value = String(percent);
            els.readingContrastValue.textContent = percent + '%';
            els.btnResetReadingContrast.disabled = percent === 100;
        }

        function applyPaperTone(tone) {
            state.paperTone = tone || 'none';
            savePreferences();
            const toneClasses = ['page-tint-sepia', 'page-tint-contrast', 'page-tint-dark'];
            [els.pageSlotA, els.pageSlotB, document.getElementById('splitPageSheet'), ...document.querySelectorAll('#continuousPdfViewer .page')].forEach(el => {
                if (!el) return;
                el.classList.remove(...toneClasses);
                if (state.paperTone === 'sepia') el.classList.add('page-tint-sepia');
                else if (state.paperTone === 'contrast') el.classList.add('page-tint-contrast');
                else if (state.paperTone === 'dark') el.classList.add('page-tint-dark');
            });
            if (els.readingStage) {
                els.readingStage.classList.toggle('desk-midnight', state.paperTone === 'dark');
            }
            document.querySelectorAll('.paper-tone-card').forEach(btn => {
                const isSelected = btn.dataset.paperTone === state.paperTone;
                btn.className = isSelected
                    ? 'paper-tone-card p-2.5 rounded-xl border-2 border-stone-900 bg-white text-center cursor-pointer'
                    : 'paper-tone-card p-2.5 rounded-xl border border-stone-200 bg-white text-center cursor-pointer';
            });
        }

        // IndexedDB Offline Storage
        const DB_NAME = 'OtzarSeforimOfflineDB';
        const DB_VERSION = 3;
        const STORE_RECENTS = 'recent_seforim';
        const STORE_META = 'sefer_metadata';
        const STORE_OCR_CACHE = 'chapter_ocr_cache';
        let dbInstance = null;

        function openDatabase() {
            if (dbInstance) return Promise.resolve(dbInstance);
            return new Promise((resolve, reject) => {
                const req = indexedDB.open(DB_NAME, DB_VERSION);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains(STORE_RECENTS)) db.createObjectStore(STORE_RECENTS, { keyPath: 'id' });
                    if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'seferId' });
                    if (db.objectStoreNames.contains('search_index')) db.deleteObjectStore('search_index');
                    if (db.objectStoreNames.contains(STORE_OCR_CACHE)) db.deleteObjectStore(STORE_OCR_CACHE);
                };
                req.onsuccess = (e) => {
                    dbInstance = e.target.result;
                    resolve(dbInstance);
                };
                req.onerror = () => reject(req.error);
            });
        }

        async function resolveSeferIdentity(bytes, title, existingId) {
            const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
            const contentId = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
            if (existingId) return { id: existingId, contentId };

            const legacyId = `sefer_${title.replace(/\s+/g, '_')}_${bytes.byteLength}`;
            const legacyMetadata = await loadSeferMetadata(legacyId);
            if (legacyMetadata?.contentId === contentId) return { id: legacyId, contentId };

            try {
                const db = await openDatabase();
                const recent = await new Promise((resolve, reject) => {
                    const request = db.transaction(STORE_RECENTS).objectStore(STORE_RECENTS).get(legacyId);
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                });
                const previousBytes = recent?.pdfBytes;
                if (previousBytes?.length === bytes.length && bytes.every((value, index) => value === previousBytes[index])) {
                    return { id: legacyId, contentId };
                }
            } catch (error) {
                console.warn('Could not look up legacy document identity:', error);
            }
            return { id: legacyId + '_' + contentId, contentId };
        }

        async function upsertRecentSefer(id, title, totalPages, pdfBytes) {
            try {
                const db = await openDatabase();
                const tx = db.transaction(STORE_RECENTS, 'readwrite');
                tx.objectStore(STORE_RECENTS).put({
                    id,
                    title,
                    totalPages,
                    lastPage: state.currentPage || 1,
                    pdfBytes,
                    updatedAt: Date.now()
                });
                tx.oncomplete = () => renderRecentsList();
            } catch (e) {}
        }

        async function getAllRecents() {
            try {
                const db = await openDatabase();
                return await new Promise((resolve) => {
                    const tx = db.transaction(STORE_RECENTS, 'readonly');
                    const req = tx.objectStore(STORE_RECENTS).getAll();
                    req.onsuccess = () => resolve((req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
                    req.onerror = () => resolve([]);
                });
            } catch (e) {
                return [];
            }
        }

        async function deleteRecentSefer(id) {
            try {
                const db = await openDatabase();
                const tx = db.transaction(STORE_RECENTS, 'readwrite');
                tx.objectStore(STORE_RECENTS).delete(id);
                tx.oncomplete = () => renderRecentsList();
            } catch (e) {}
        }

        function waitForIndexedDbTransaction(tx) {
            return new Promise((resolve, reject) => {
                tx.oncomplete = resolve;
                tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
                tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction was aborted.'));
            });
        }

        async function saveSeferMetadata() {
            if (!state.seferId) return false;
            try {
                const metadata = structuredClone({
                    seferId: state.seferId,
                    contentId: state.contentId,
                    currentPage: state.currentPage,
                    spreadMode: state.spreadMode,
                    readingMode: state.readingMode,
                    isRTL: state.isRTL,
                    zoom: state.zoom,
                    bookmarks: state.bookmarks,
                    haaros: state.haaros,
                    highlights: state.highlights,
                    dafStartOffset: state.dafStartOffset,
                    trimMargins: state.trimMargins,
                    readingContrast: state.readingContrast,
                    chapterIndex: state.chapterIndex,
                    ocrModelOverride: state.ocrModelOverride
                });
                const db = await openDatabase();
                const tx = db.transaction(STORE_META, 'readwrite');
                tx.objectStore(STORE_META).put(metadata);
                await waitForIndexedDbTransaction(tx);
                return true;
            } catch (error) {
                console.error('Could not save study data:', error);
                return false;
            }
        }

        async function loadSeferMetadata(seferId) {
            try {
                const db = await openDatabase();
                return await new Promise((resolve) => {
                    const tx = db.transaction(STORE_META, 'readonly');
                    const req = tx.objectStore(STORE_META).get(seferId);
                    req.onsuccess = () => resolve(req.result || null);
                    req.onerror = () => resolve(null);
                });
            } catch (e) {
                return null;
            }
        }

        async function detectPdfTypographyProfile(pdfDoc) {
            const fallbackModel = 'heb_best';
            const fallback = {
                modelKey: fallbackModel,
                reason: 'No reliable embedded typography metadata; use regular Hebrew print (standard seforim type, circa 1970s), never infer Rashi script',
                confidence: 'fallback',
                fontNames: []
            };
            if (!pdfDoc) return fallback;

            try {
                const metadata = await pdfDoc.getMetadata().catch(() => null);
                const info = metadata?.info || {};
                const xmp = metadata?.metadata;
                const xmpValues = xmp && typeof xmp.getAll === 'function' ? xmp.getAll() : {};
                const metadataHints = Object.entries(xmpValues || {})
                    .filter(([key]) => /subject|description|type|format|script|font|keyword/i.test(key))
                    .flatMap(([, value]) => Array.isArray(value) ? value.flat(Infinity) : [value]);
                // Do not classify a sefer from its title or author's name: "Rashi" in a title
                // does not prove the scan itself uses Rashi script.
                const metadataText = [info.Subject, info.Keywords, ...metadataHints]
                    .filter(value => typeof value === 'string').join(' ').toLowerCase();
                // A subject/keyword mentioning Rashi is about the book's content, not proof
                // that its typography is Rashi script. Only explicit font/script metadata counts.
                const fontScriptText = Object.entries(xmpValues || {})
                    .filter(([key]) => /font|script/i.test(key))
                    .flatMap(([, value]) => Array.isArray(value) ? value.flat(Infinity) : [value])
                    .filter(value => typeof value === 'string').join(' ').toLowerCase();

                const explicitRashi = /rashi|רש[״׳']?י|כתב\s*רש/.test(fontScriptText);
                const explicitPointed = /pointed|vowelled|vocalized|nikud|ניקוד|מנוקד/.test(metadataText);
                const fontHebrewCounts = new Map();
                let sampleHebrew = 0;
                let sampleMarks = 0;

                // Inspect a few real PDF text runs. PDF.js exposes the actual embedded font
                // objects here; this is stronger evidence than a filename or guessed book title.
                const totalPages = Math.max(0, Number(pdfDoc.numPages) || 0);
                // Sample across the document rather than only its opening pages: title pages and
                // introductions can use typography that differs from the actual sefer text.
                const sampleCount = Math.min(5, totalPages);
                const samplePageNumbers = [...new Set(Array.from(
                    { length: sampleCount },
                    (_, index) => sampleCount <= 1
                        ? 1
                        : 1 + Math.round(index * (totalPages - 1) / (sampleCount - 1))
                ))];
                for (const pageNumber of samplePageNumbers) {
                    const page = await pdfDoc.getPage(pageNumber);
                    const content = await page.getTextContent();
                    for (const item of content.items || []) {
                        const value = String(item.str || '');
                        const hebrewCount = (value.match(/[\u05D0-\u05EA]/g) || []).length;
                        if (!hebrewCount) continue;
                        sampleHebrew += hebrewCount;
                        sampleMarks += (value.match(/[\u0591-\u05AF\u05B0-\u05BC\u05C7]/g) || []).length;

                        let fontLabel = String(item.fontName || '');
                        try {
                            const font = item.fontName && page.commonObjs ? page.commonObjs.get(item.fontName) : null;
                            fontLabel += ' ' + String(font?.name || '') + ' ' + String(font?.fontFamily || '') + ' ' + String(font?.loadedName || '');
                        } catch (error) {
                            // A font may not be available in the shared object cache yet.
                        }
                        const normalizedFont = fontLabel.replace(/^[^\s]+\s*/, '').toLowerCase();
                        const previous = fontHebrewCounts.get(normalizedFont) || 0;
                        fontHebrewCounts.set(normalizedFont, previous + hebrewCount);
                    }
                }

                const fontNames = [...fontHebrewCounts.entries()]
                    .filter(([, count]) => count >= 4)
                    .sort((a, b) => b[1] - a[1])
                    .map(([name]) => name)
                    .filter(Boolean);
                const fontText = fontNames.join(' ');
                const rashiHebrewCount = [...fontHebrewCounts.entries()]
                    .filter(([name]) => /rashi|rashiscript|כתב.?רש/.test(name))
                    .reduce((sum, [, count]) => sum + count, 0);
                // Ignore incidental Rashi-font snippets (e.g. a footnote or a title-page flourish).
                const rashiFont = rashiHebrewCount >= 12 && rashiHebrewCount / Math.max(1, sampleHebrew) >= 0.12;
                const otherHebrewFontCount = [...fontHebrewCounts.entries()]
                    .filter(([name, count]) => count >= 8 && !/rashi|rashiscript|כתב.?רש/.test(name))
                    .reduce((sum, [, count]) => sum + count, 0);

                if (explicitRashi || rashiFont) {
                    const mixedScript = rashiFont && otherHebrewFontCount >= 8;
                    return {
                        modelKey: mixedScript ? 'heb_combined' : 'heb_rashi',
                        reason: explicitRashi
                            ? 'PDF document metadata identifies Rashi script'
                            : mixedScript
                                ? 'Embedded PDF fonts identify both Rashi and standard Hebrew'
                                : 'Embedded PDF font identifies Rashi script',
                        confidence: 'high',
                        fontNames
                    };
                }

                const pointedRatio = sampleHebrew ? sampleMarks / sampleHebrew : 0;
                if (explicitPointed || (sampleHebrew >= 40 && pointedRatio >= 0.035)) {
                    return {
                        modelKey: 'heocr_pointed',
                        reason: explicitPointed ? 'PDF metadata identifies pointed Hebrew' : 'Embedded text contains substantial Hebrew vowel marks',
                        confidence: explicitPointed ? 'high' : 'medium',
                        fontNames
                    };
                }

                return { ...fallback, fontNames };
            } catch (error) {
                console.info('Could not inspect PDF typography metadata; using the default Hebrew OCR model.', error);
                return fallback;
            }
        }

        // =========================================================================
        // 4. PDF LOADING & RENDERING ENGINE
        // =========================================================================
        let pendingPdfLoad = Promise.resolve();

        function loadPdfFromBytes(uint8Array, title, customId = null, options = {}) {
            pendingPdfLoad = pendingPdfLoad.then(() => openPdfFromBytes(uint8Array, title, customId, options));
            return pendingPdfLoad;
        }

        async function openPdfFromBytes(uint8Array, title, customId, options) {
            try {
                const safeCopy = new Uint8Array(uint8Array.byteLength);
                safeCopy.set(uint8Array);
                const { id, contentId } = await resolveSeferIdentity(safeCopy, title, customId);
                const loadingTask = pdfjsLib.getDocument({ data: safeCopy.slice(), ...pdfResourceOptions, isEvalSupported: false });
                let pdfDoc;
                try {
                    pdfDoc = await loadingTask.promise;
                } catch (error) {
                    await loadingTask.destroy().catch(() => {});
                    throw error;
                }

                if (continuousPageSaveTimer) {
                    clearTimeout(continuousPageSaveTimer);
                    continuousPageSaveTimer = null;
                    await saveSeferMetadata();
                }
                const savedMeta = await loadSeferMetadata(id);
                state.rawPdfBytes = safeCopy;
                state.seferId = id;
                state.contentId = contentId;
                state.seferTitle = title.replace(/\.pdf$/i, '');
                if (options.forcePageMode) state.readingMode = 'pages';
                state.pdfDoc = pdfDoc;
                state.totalPages = pdfDoc.numPages;
                state.pdfOcrProfile = null;
                state.pdfOcrProfilePromise = detectPdfTypographyProfile(pdfDoc);
                activeHighlightDrawing = null;

                if (savedMeta) {
                    state.currentPage = Math.min(Math.max(1, savedMeta.currentPage || 1), state.totalPages);
                    state.spreadMode = savedMeta.spreadMode || state.spreadMode;
                    if (!options.forcePageMode && (savedMeta.readingMode === 'scroll' || savedMeta.readingMode === 'pages')) state.readingMode = savedMeta.readingMode;
                    state.isRTL = savedMeta.isRTL !== undefined ? savedMeta.isRTL : state.isRTL;
                    state.zoom = Math.min(6, Math.max(0.5, Number(savedMeta.zoom) || 1.0));
                    state.bookmarks = savedMeta.bookmarks || [];
                    state.haaros = savedMeta.haaros || [];
                    state.highlights = savedMeta.highlights || {};
                    state.dafStartOffset = savedMeta.dafStartOffset || 0;
                    state.trimMargins = Boolean(savedMeta.trimMargins);
                    state.chapterIndex = savedMeta.chapterIndex || null;
                    state.ocrModelOverride = savedMeta.ocrModelOverride || null;
                    selectedOcrEngine = ['eng_best', 'heb_eng'].includes(state.ocrModelOverride) ? state.ocrModelOverride : 'heb_best';
                    document.querySelectorAll('.ocr-engine-btn').forEach(button => {
                        button.classList.toggle('active', button.dataset.engine === selectedOcrEngine);
                    });
                    const advancedOcrOptions = document.querySelector('.ocr-advanced-models');
                    if (advancedOcrOptions) advancedOcrOptions.open = !['otzaria_hybrid', 'heb_best', 'eng_best', 'heb_eng'].includes(selectedOcrEngine);
                } else {
                    state.currentPage = 1;
                    state.bookmarks = [];
                    state.haaros = [];
                    state.highlights = {};
                    state.dafStartOffset = 0;
                    state.trimMargins = false;
                    state.chapterIndex = null;
                    state.ocrModelOverride = null;
                    selectedOcrEngine = 'heb_best';
                    document.querySelectorAll('.ocr-engine-btn').forEach(button => {
                        button.classList.toggle('active', button.dataset.engine === selectedOcrEngine);
                    });
                    const advancedOcrOptions = document.querySelector('.ocr-advanced-models');
                    if (advancedOcrOptions) advancedOcrOptions.open = !['otzaria_hybrid', 'heb_best', 'eng_best', 'heb_eng', 'heocr_phist'].includes(selectedOcrEngine);
                }
                state.highlightSequence = 0;
                for (const strokes of Object.values(state.highlights)) {
                    for (const stroke of strokes || []) state.highlightSequence = Math.max(state.highlightSequence, Number(stroke.order) || 0);
                }
                applyReadingContrast(savedMeta?.readingContrast ?? 100);
                state.chapterIndexPromise = null;
                state.previousJumpPage = null;
                document.getElementById('btnReturnJump')?.classList.add('hidden');

                // Register in Multi-Sefer Open Tabs Bar
                const existingTabIdx = state.openTabs.findIndex(t => t.id === id);
                if (existingTabIdx >= 0) {
                    state.openTabs[existingTabIdx].pdfBytes = safeCopy;
                    state.openTabs[existingTabIdx].currentPage = state.currentPage;
                } else {
                    state.openTabs.push({
                        id,
                        title: state.seferTitle,
                        pdfBytes: safeCopy,
                        currentPage: state.currentPage,
                        totalPages: state.totalPages
                    });
                }
                renderOpenSeforimTabs();

                ++zoomRequest;
                clearTimeout(pinchSettleTimer);
                pendingZoom = null;
                els.welcomeScreen.classList.add('hidden');
                els.bookViewport.classList.remove('hidden');
                document.querySelectorAll('#workspaceMenus [data-needs-pdf]').forEach(command => {
                    command.disabled = false;
                });
                els.centerDocControls.classList.remove('hidden');
                els.centerDocControls.classList.add('flex');
                els.studyToolsBar.classList.remove('hidden');
                els.studyToolsBar.classList.add('flex');
                els.bottomHud.classList.remove('hidden');
                els.edgeFlipLeft.classList.remove('hidden');
                els.edgeFlipLeft.classList.add('flex');
                els.edgeFlipRight.classList.remove('hidden');
                els.edgeFlipRight.classList.add('flex');

                if (state.autoHideSidebar) setSidebarOpen('left', false);
                updateSidebarUI();
                pendingPageScroll = { pdf: state.pdfDoc, page: state.currentPage, edge: 'top' };

                if (savedMeta && Number.isFinite(Number(savedMeta.zoom)) && Number(savedMeta.zoom) > 0) {
                    // A saved reading zoom is intentional; don't overwrite it with Fit Page on reopen.
                    updateZoomControls();
                    resetPanOffset();
                } else {
                    await fitZoom('height', false);
                }

                els.activeSeferTitle.textContent = state.seferTitle;
                els.totalPagesLabel.textContent = state.totalPages;
                els.pageScrubber.max = state.totalPages;

                updateDirectionUI();
                updateSpreadUI();
                updateReadingModeUI();
                applyTrimMarginsUI();
                applyPaperTone(state.paperTone);
                renderBookmarksList();
                renderHaarosList();
                await renderSpread();
                renderPdfOutline();

                await upsertRecentSefer(id, state.seferTitle, state.totalPages, state.rawPdfBytes);
            } catch (err) {
                console.error('Error loading PDF:', err);
                showToast(err?.name === 'PasswordException'
                    ? 'This PDF is password-protected. Open an unlocked copy.'
                    : 'Could not open PDF file.');
            }
        }

        let pendingSpreadTurnDirection = undefined;
        let pendingPageScroll = null;
        let companionRenderRequest = 0;
        let continuousPdfViewer = null;
        let continuousPdfEventBus = null;
        let continuousPdfDocument = null;
        let continuousPageSaveTimer = null;

        function initContinuousPdfViewer() {
            if (continuousPdfViewer) return continuousPdfViewer;
            if (!window.pdfjsViewer || !window.pdfjsViewer.PDFViewer || !window.pdfjsViewer.EventBus) {
                throw new Error('The bundled PDF.js continuous viewer did not load.');
            }
            continuousPdfEventBus = new window.pdfjsViewer.EventBus();
            const linkService = new window.pdfjsViewer.PDFLinkService({ eventBus: continuousPdfEventBus });
            continuousPdfViewer = new window.pdfjsViewer.PDFViewer({
                container: els.continuousScrollContainer,
                viewer: els.continuousPdfViewer,
                eventBus: continuousPdfEventBus,
                linkService: linkService,
                textLayerMode: 1,
                scriptingManager: null,
                removePageBorders: false,
                maxCanvasPixels: 16 * 1024 * 1024
            });
            linkService.setViewer(continuousPdfViewer);

            continuousPdfEventBus.on('pagesinit', () => {
                if (state.readingMode !== 'scroll' || !state.pdfDoc) return;
                continuousPdfViewer.currentScale = Math.max(0.5, state.zoom * 1.15);
                continuousPdfViewer.currentPageNumber = state.currentPage;
            });
            continuousPdfEventBus.on('pagechanging', event => {
                if (state.readingMode === 'scroll' && state.pdfDoc && Number.isFinite(event.pageNumber)) {
                    updateCurrentPageChrome(event.pageNumber);
                }
            });
            continuousPdfEventBus.on('pagerendered', event => {
                if (state.readingMode === 'scroll' && state.pdfDoc === continuousPdfDocument) {
                    const bitmap = event.source?.canvas;
                    if (state.pdfDoc && bitmap && !event.cssTransform && !event.isDetailView && !event.error) {
                        cacheRenderedPagePreview(state.pdfDoc, event.pageNumber, bitmap);
                    }
                    requestAnimationFrame(() => renderContinuousPageLayers(event.pageNumber));
                }
            });
            continuousPdfEventBus.on('textlayerrendered', event => {
                if (state.readingMode !== 'scroll' || !continuousPdfViewer) return;
                const pageView = continuousPdfViewer.getPageView(event.pageNumber - 1);
                const pageDiv = pageView && pageView.div;
                if (pageDiv && pageDiv.dataset.invalidEmbeddedText === 'true') {
                    const textLayer = pageDiv.querySelector('.textLayer');
                    if (textLayer) textLayer.style.display = 'none';
                }
            });
            return continuousPdfViewer;
        }

        let pageScrubberDragging = false;
        function syncPageScrubber(pageNumber) {
            if (pageScrubberDragging) return;
            els.pageScrubber.value = pageNumber;
            els.pageScrubberLabel.textContent = `${pageNumber} / ${state.totalPages}`;
        }

        function updateCurrentPageChrome(pageNumber) {
            const target = Math.min(state.totalPages, Math.max(1, Math.floor(pageNumber)));
            state.currentPage = target;
            els.pageNumberInput.value = target;
            syncPageScrubber(target);
            const dafText = pageToDafLabel(target);
            els.dafBadgeHebrew.textContent = dafText;
            els.haarahTargetPageLabel.textContent = dafText + ' (עמ׳ ' + target + ')';
            const progress = document.getElementById('readingProgressBar');
            if (progress) progress.style.width = (state.totalPages > 1 ? Math.round(target / state.totalPages * 100) : 100) + '%';
            const activeTab = state.openTabs.find(tab => tab.id === state.seferId);
            if (activeTab) {
                activeTab.currentPage = target;
                renderOpenSeforimTabs();
            }
            renderHaarosList();
            if (continuousPageSaveTimer) clearTimeout(continuousPageSaveTimer);
            continuousPageSaveTimer = setTimeout(() => {
                continuousPageSaveTimer = null;
                saveSeferMetadata();
            }, 450);
        }

        function renderContinuousPageLayers(pageNumber) {
            if (!continuousPdfViewer || !state.pdfDoc || continuousPdfDocument !== state.pdfDoc) return;
            const pageView = continuousPdfViewer.getPageView(pageNumber - 1);
            const pageDiv = pageView && pageView.div;
            const pdfCanvas = pageDiv && pageDiv.querySelector('canvas');
            if (!pageDiv || !pdfCanvas || !pdfCanvas.width || !pdfCanvas.height) return;

            // Keep PDF.js text selection only when the embedded text is real and usable.
            if (!pageDiv.dataset.embeddedTextChecked && pageView.pdfPage) {
                pageDiv.dataset.embeddedTextChecked = 'pending';
                pageView.pdfPage.getTextContent().then(content => {
                    const rawText = (content.items || []).map(item => item.str || '').join(' ');
                    if (!isUsableEmbeddedPdfText(rawText)) {
                        pageDiv.dataset.invalidEmbeddedText = 'true';
                        const textLayer = pageDiv.querySelector('.textLayer');
                        if (textLayer) textLayer.style.display = 'none';
                    }
                    pageDiv.dataset.embeddedTextChecked = 'true';
                }).catch(() => { pageDiv.dataset.embeddedTextChecked = 'error'; });
            }

            pageDiv.classList.add('otzar-scroll-page');
            pageDiv.classList.toggle('trim-margins', Boolean(state.trimMargins));
            pageDiv.classList.remove('page-tint-sepia', 'page-tint-contrast', 'page-tint-dark');
            if (state.paperTone === 'sepia') pageDiv.classList.add('page-tint-sepia');
            else if (state.paperTone === 'contrast') pageDiv.classList.add('page-tint-contrast');
            else if (state.paperTone === 'dark') pageDiv.classList.add('page-tint-dark');
            pageDiv.style.position = 'relative';
            let layers = pageDiv.querySelector('.otzar-scroll-annotation-layers');
            if (!layers) {
                layers = document.createElement('div');
                layers.className = 'otzar-scroll-annotation-layers';
                Object.assign(layers.style, { position: 'absolute', inset: '0', zIndex: '20', pointerEvents: 'none' });

                const highlightCanvas = document.createElement('canvas');
                highlightCanvas.className = 'otzar-scroll-highlight-layer';
                const ocrCanvas = document.createElement('canvas');
                ocrCanvas.className = 'otzar-scroll-ocr-layer';
                const pinsLayer = document.createElement('div');
                pinsLayer.className = 'otzar-scroll-pins-layer';
                layers.append(highlightCanvas, ocrCanvas, pinsLayer);
                pageDiv.appendChild(layers);

                attachHighlighterEvents(highlightCanvas);
                attachOcrSelectionEvents(ocrCanvas, null);
                attachPinPlacementEvents(pageDiv, highlightCanvas);
            }

            const highlightCanvas = layers.querySelector('.otzar-scroll-highlight-layer');
            const ocrCanvas = layers.querySelector('.otzar-scroll-ocr-layer');
            const pinsLayer = layers.querySelector('.otzar-scroll-pins-layer');
            for (const canvas of [highlightCanvas, ocrCanvas]) {
                canvas.width = pdfCanvas.width;
                canvas.height = pdfCanvas.height;
                canvas.style.width = '100%';
                canvas.style.height = '100%';
                canvas.dataset.pageNumber = String(pageNumber);
            }
            drawHighlightsForSlot(pageNumber, highlightCanvas);
            renderPinsForSlot(pageNumber, pinsLayer);
            const highlightActive = state.activeTool === 'highlight';
            highlightCanvas.style.pointerEvents = highlightActive ? 'auto' : 'none';
            highlightCanvas.style.cursor = highlightActive ? 'crosshair' : 'default';
            const ocrActive = state.activeTool === 'ocr';
            ocrCanvas.style.pointerEvents = ocrActive ? 'auto' : 'none';
            ocrCanvas.style.cursor = ocrActive ? 'crosshair' : 'default';
            pageDiv.style.cursor = state.activeTool === 'note' ? 'copy' : 'default';
        }

        function updateReadingModeUI() {
            let scrollMode = state.readingMode === 'scroll';
            els.seferSpreadContainer.classList.toggle('hidden', scrollMode);
            els.continuousScrollContainer.classList.toggle('hidden', !scrollMode);
            els.bookViewport.style.overflow = scrollMode ? 'hidden' : 'auto';
            if (scrollMode && state.pdfDoc) {
                try {
                    const viewer = initContinuousPdfViewer();
                    if (continuousPdfDocument !== state.pdfDoc) {
                        viewer.setDocument(state.pdfDoc);
                        continuousPdfDocument = state.pdfDoc;
                    } else {
                        viewer.currentScale = Math.max(0.5, state.zoom * 1.15);
                        viewer.currentPageNumber = state.currentPage;
                    }
                } catch (error) {
                    state.readingMode = 'pages';
                    scrollMode = false;
                    showToast('Continuous scrolling could not load. The normal page reader is still available.');
                }
            }
            els.seferSpreadContainer.classList.toggle('hidden', scrollMode);
            els.continuousScrollContainer.classList.toggle('hidden', !scrollMode);
            els.btnToggleScroll.classList.toggle('active', scrollMode);
            els.btnToggleScroll.setAttribute('aria-pressed', String(scrollMode));
            els.btnToggleScroll.title = scrollMode ? 'Return to page mode' : 'Continuous vertical scrolling';
            els.btnToggleScroll.querySelector('span').textContent = scrollMode ? 'Scrolling' : 'Scroll';
            els.bookViewport.style.overflow = scrollMode ? 'hidden' : 'auto';
            els.bookViewport.style.cursor = !scrollMode && state.activeTool === 'read' ? 'grab' : 'default';
            if (scrollMode) requestAnimationFrame(() => continuousPdfViewer?.update());
            els.chavrusaSplitPane.classList.toggle('hidden', scrollMode || !state.splitViewActive);
            els.chavrusaSplitPane.classList.toggle('flex', !scrollMode && state.splitViewActive);
            if (!scrollMode) {
                if (continuousPdfViewer && continuousPdfDocument) {
                    continuousPdfViewer.setDocument(null);
                    continuousPdfDocument = null;
                }
                els.edgeFlipLeft.classList.remove('hidden');
                els.edgeFlipRight.classList.remove('hidden');
            } else {
                els.edgeFlipLeft.classList.add('hidden');
                els.edgeFlipRight.classList.add('hidden');
            }
        }

        async function renderSpread(turnDirection = null) {
            if (!state.pdfDoc) return;
            if (state.readingMode === 'scroll') {
                updateZoomControls();
                if (continuousPdfViewer && continuousPdfDocument === state.pdfDoc) {
                    continuousPdfViewer.currentScale = Math.max(0.5, state.zoom * 1.15);
                    saveSeferMetadata();
                }
                return;
            }
            if (state.isRendering) {
                pendingSpreadTurnDirection = turnDirection;
                return;
            }
            state.isRendering = true;

            try {
                const renderZoom = state.zoom;
                const renderDocument = state.pdfDoc;
                const pageA = state.currentPage;
                const renderSpreadMode = state.spreadMode;
                const hasPageB = (renderSpreadMode === 2) && (pageA + 1 <= state.totalPages);
                const pageB = hasPageB ? pageA + 1 : null;

                els.pageNumberInput.value = pageA;
                syncPageScrubber(pageA);
                const dafText = pageToDafLabel(pageA);
                els.dafBadgeHebrew.textContent = dafText;
                els.haarahTargetPageLabel.textContent = `${dafText} (עמ׳ ${pageA})`;

                const progTrack = document.getElementById('readingProgressTrack');
                const progBar = document.getElementById('readingProgressBar');
                if (progTrack && progBar) {
                    progTrack.classList.remove('hidden');
                    const pct = state.totalPages > 1 ? Math.round((pageA / state.totalPages) * 100) : 100;
                    progBar.style.width = `${pct}%`;
                    progBar.style.float = state.isRTL ? 'right' : 'left';
                }


                const isCurrent = () => state.pdfDoc === renderDocument
                    && state.readingMode === 'pages' && state.zoom === renderZoom
                    && state.currentPage === pageA && state.spreadMode === renderSpreadMode;
                const first = await rasterizePage(renderDocument, pageA, pageScale(hasPageB) * renderZoom, isCurrent);
                if (!first || !isCurrent()) return;

                const second = hasPageB
                    ? await rasterizePage(renderDocument, pageB, pageScale(true) * renderZoom, isCurrent)
                    : null;
                if (!isCurrent() || (hasPageB && !second)) return;

                els.seferSpreadContainer.style.flexDirection = (state.spreadMode === 2 && state.isRTL) ? 'row-reverse' : 'row';

                if (turnDirection) {
                    els.seferSpreadContainer.classList.remove('anim-turn-next-rtl', 'anim-turn-prev-rtl');
                    void els.seferSpreadContainer.offsetWidth;
                    els.seferSpreadContainer.classList.add(
                        turnDirection === 'left' ? 'anim-turn-next-rtl' : 'anim-turn-prev-rtl'
                    );
                }

                commitPageSlot(first, pageA, 'A', hasPageB);
                if (second) commitPageSlot(second, pageB, 'B', true);
                els.pageSlotB.classList.toggle('hidden', !second);
                if (pendingPageScroll?.pdf === renderDocument && pendingPageScroll.page === pageA) {
                    const viewport = els.bookViewport;
                    viewport.scrollTop = pendingPageScroll.edge === 'bottom' ? viewport.scrollHeight - viewport.clientHeight : 0;
                    pendingPageScroll = null;
                }

                renderHaarosList();
                saveSeferMetadata();
            } finally {
                state.isRendering = false;
                const activeTab = state.openTabs.find(t => t.id === state.seferId);
                if (activeTab) {
                    activeTab.currentPage = state.currentPage;
                    renderOpenSeforimTabs();
                }
                if (pendingSpreadTurnDirection !== undefined) {
                    const nextDir = pendingSpreadTurnDirection;
                    pendingSpreadTurnDirection = undefined;
                    renderSpread(nextDir);
                }
            }
        }

        function pageScale(isTwoPage) {
            return isTwoPage ? 0.92 : 1.15;
        }

        async function rasterizePage(pdfDocument, pageNumber, scale, isCurrent) {
            const page = await pdfDocument.getPage(pageNumber);
            if (!isCurrent()) return null;

            const viewport = page.getViewport({ scale });
            const requestedDpr = Math.min(Math.max(window.devicePixelRatio || 1, 2.5), 3.5);
            const pixelBudgetDpr = Math.sqrt((48 * 1024 * 1024) / Math.max(1, viewport.width * viewport.height));
            const dimensionBudgetDpr = 16000 / Math.max(viewport.width, viewport.height);
            const dpr = Math.min(requestedDpr, pixelBudgetDpr, dimensionBudgetDpr);
            const bitmap = document.createElement('canvas');
            bitmap.width = Math.max(1, Math.floor(viewport.width * dpr));
            bitmap.height = Math.max(1, Math.floor(viewport.height * dpr));
            const canvasContext = bitmap.getContext('2d', { alpha: false });

            await page.render({
                canvasContext,
                viewport,
                background: '#fffdf9',
                transform: [dpr, 0, 0, dpr, 0, 0],
            }).promise;
            return {
                bitmap,
                dpr,
                cssWidth: Math.max(1, Math.floor(viewport.width)),
                cssHeight: Math.max(1, Math.floor(viewport.height)),
            };
        }

        function commitPageBitmap(frame, slot, canvas) {
            const { bitmap, cssWidth, cssHeight } = frame;
            slot.style.width = canvas.style.width = `${cssWidth}px`;
            slot.style.height = canvas.style.height = `${cssHeight}px`;
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            canvas.getContext('2d', { alpha: false }).drawImage(bitmap, 0, 0);
            bitmap.width = bitmap.height = 0;
        }

        function commitPageSlot(frame, pageNum, slotKey, isTwoPage) {
            const slotEl = els[`pageSlot${slotKey}`];
            const hlCanvas = els[`hlCanvas${slotKey}`];
            const pinsLayer = els[`pinsLayer${slotKey}`];
            const footerEl = els[`pageFooter${slotKey}`];
            const { cssWidth, cssHeight, dpr } = frame;

            cacheRenderedPagePreview(state.pdfDoc, pageNum, frame.bitmap);
            commitPageBitmap(frame, slotEl, els[`pdfCanvas${slotKey}`]);
            slotEl.classList.remove('spine-crease-left', 'spine-crease-right');
            if (isTwoPage) {
                const rightSpine = state.isRTL === (slotKey === 'A');
                slotEl.classList.add(rightSpine ? 'spine-crease-right' : 'spine-crease-left');
            }

            hlCanvas.width = Math.floor(cssWidth * dpr);
            hlCanvas.height = Math.floor(cssHeight * dpr);
            hlCanvas.style.width = `${cssWidth}px`;
            hlCanvas.style.height = `${cssHeight}px`;
            hlCanvas.dataset.pageNumber = pageNum;

            const ocrCanvas = document.getElementById(slotKey === 'A' ? 'ocrCanvasA' : 'ocrCanvasB');
            if (ocrCanvas) {
                ocrCanvas.width = cssWidth;
                ocrCanvas.height = cssHeight;
                ocrCanvas.dataset.pageNumber = pageNum;
            }

            drawHighlightsForSlot(pageNum, hlCanvas);
            renderPinsForSlot(pageNum, pinsLayer);

            const span = footerEl.querySelector('span');
            if (span) {
                span.textContent = `${pageToDafLabel(pageNum)} • ${pageNum}`;
            }
        }

        // =========================================================================
        // 6. PAGE NAVIGATION & DIRECTION CONTROLS
        // =========================================================================
        function stepForward() {
            const step = state.readingMode === 'pages' && state.spreadMode === 2 ? 2 : 1;
            goToPage(state.currentPage + step, false);
        }

        function stepBackward() {
            const step = state.readingMode === 'pages' && state.spreadMode === 2 ? 2 : 1;
            goToPage(state.currentPage - step, false);
        }

        function handleLeftArrowAction() {
            if (state.isRTL) stepForward();
            else stepBackward();
        }

        function handleRightArrowAction() {
            if (state.isRTL) stepBackward();
            else stepForward();
        }

        function goToPage(pageNum, recordJumpHistory = true, scrollEdge = 'top') {
            if (!state.pdfDoc) return;
            const target = Math.min(Math.max(1, Math.floor(pageNum)), state.totalPages);
            if (target === state.currentPage) {
                if (state.readingMode === 'scroll' && continuousPdfViewer) continuousPdfViewer.currentPageNumber = target;
                return;
            }

            if (recordJumpHistory && Math.abs(target - state.currentPage) > 1) {
                state.previousJumpPage = state.currentPage;
                const returnBtn = document.getElementById('btnReturnJump');
                const returnLbl = document.getElementById('returnJumpLabel');
                if (returnBtn && returnLbl) {
                    returnLbl.textContent = `חזור ל${pageToDafLabel(state.previousJumpPage)}`;
                    returnBtn.classList.remove('hidden');
                    returnBtn.classList.add('flex');
                }
            }

            const dir = target > state.currentPage ? (state.isRTL ? 'left' : 'right') : (state.isRTL ? 'right' : 'left');
            state.currentPage = target;
            if (state.readingMode === 'scroll' && continuousPdfViewer) {
                continuousPdfViewer.currentPageNumber = target;
                saveSeferMetadata();
                return;
            }
            resetPanOffset();
            pendingPageScroll = { pdf: state.pdfDoc, page: target, edge: scrollEdge };
            renderSpread(dir);
        }

        const pagePreviewCache = new WeakMap();

        function previewCacheFor(pdf) {
            if (!pagePreviewCache.has(pdf)) pagePreviewCache.set(pdf, new Map());
            return pagePreviewCache.get(pdf);
        }

        function createPagePreview(width, height) {
            const scale = Math.min(108 / width, 144 / height);
            const thumbnail = document.createElement('canvas');
            thumbnail.width = Math.max(1, Math.round(width * scale));
            thumbnail.height = Math.max(1, Math.round(height * scale));
            return { thumbnail, scale };
        }

        function cachePagePreview(pdf, number, thumbnail) {
            const cache = previewCacheFor(pdf);
            cache.set(number, thumbnail);
            if (cache.size > 96) cache.delete(cache.keys().next().value);
        }

        function cacheRenderedPagePreview(pdf, number, canvas) {
            if (!canvas.width || !canvas.height || previewCacheFor(pdf).has(number)) return;
            const { thumbnail } = createPagePreview(canvas.width, canvas.height);
            thumbnail.getContext('2d').drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
            cachePagePreview(pdf, number, thumbnail);
        }

        function initPageScrubberPreview() {
            const slider = els.pageScrubber;
            const preview = els.pageScrubberPreview;
            if (!preview) return;
            const canvas = preview.querySelector('canvas');
            const label = preview.querySelector('span');
            let requested = null;
            let rendering = false;

            function displayThumbnail(thumbnail) {
                canvas.width = thumbnail.width;
                canvas.height = thumbnail.height;
                canvas.getContext('2d').drawImage(thumbnail, 0, 0);
                canvas.classList.remove('hidden');
            }

            function hide() {
                requested = null;
                preview.classList.add('hidden');
            }

            async function renderRequestedPreview() {
                if (rendering || !requested || requested.pdf !== state.pdfDoc) return;
                const request = requested;
                const { pdf, number } = request;
                const cached = previewCacheFor(pdf).get(number);
                if (cached) {
                    displayThumbnail(cached);
                    return;
                }

                rendering = true;
                try {
                    const page = await pdf.getPage(number);
                    if (requested?.pdf !== pdf || pdf !== state.pdfDoc) return;
                    let thumbnail = previewCacheFor(pdf).get(number);
                    if (!thumbnail) {
                        const size = page.getViewport({ scale: 1 });
                        const frame = createPagePreview(size.width, size.height);
                        thumbnail = frame.thumbnail;
                        const viewport = page.getViewport({ scale: frame.scale });
                        await page.render({ canvasContext: thumbnail.getContext('2d'), viewport }).promise;
                        cachePagePreview(pdf, number, thumbnail);
                    }
                    if (requested?.pdf === pdf && requested.number === number && pdf === state.pdfDoc) {
                        displayThumbnail(thumbnail);
                    }
                } catch (error) {
                    console.info('Page preview unavailable:', error);
                } finally {
                    rendering = false;
                    if (requested !== request) void renderRequestedPreview();
                }
            }

            function show(number, fraction) {
                const pdf = state.pdfDoc;
                if (!pdf) return;
                const rect = slider.getBoundingClientRect();
                const center = rect.left + fraction * rect.width;
                preview.style.left = Math.max(8, Math.min(innerWidth - 130, center - 61)) + 'px';
                preview.style.bottom = Math.max(8, innerHeight - rect.top + 8) + 'px';
                preview.classList.remove('hidden');
                if (pdf === requested?.pdf && number === requested.number) return;

                requested = { pdf, number };
                label.textContent = 'Page ' + number;
                const cached = previewCacheFor(pdf).get(number);
                if (cached) {
                    displayThumbnail(cached);
                } else {
                    canvas.classList.add('hidden');
                    void renderRequestedPreview();
                }
            }

            function fromSlider() {
                const number = Number(slider.value);
                const fraction = (number - 1) / Math.max(1, state.totalPages - 1);
                show(number, state.isRTL ? 1 - fraction : fraction);
            }

            function fromPointer(event) {
                if (event.buttons || event.pointerType === 'touch') return;
                const rect = slider.getBoundingClientRect();
                const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
                const pageFraction = state.isRTL ? 1 - fraction : fraction;
                show(1 + Math.round(pageFraction * (state.totalPages - 1)), fraction);
            }

            slider.addEventListener('pointerenter', fromPointer);
            slider.addEventListener('pointermove', fromPointer);
            slider.addEventListener('pointerleave', hide);
            slider.addEventListener('input', fromSlider);
            slider.addEventListener('focus', fromSlider);
            slider.addEventListener('blur', hide);
            slider.addEventListener('pointercancel', hide);
            window.addEventListener('resize', hide);
            window.addEventListener('blur', hide);
        }

        function updateDirectionUI() {
            els.dirLabel.textContent = state.isRTL ? 'עב RTL' : 'EN LTR';
            els.pageScrubber.style.direction = state.isRTL ? 'rtl' : 'ltr';
            document.getElementById('prefDirRtl')?.classList.toggle('active', state.isRTL);
            document.getElementById('prefDirLtr')?.classList.toggle('active', !state.isRTL);
        }

        function updateSpreadUI() {
            if (state.spreadMode === 2) {
                els.spreadIcon.className = 'ph ph-book-open text-sm text-stone-700';
                els.spreadText.textContent = '2-Page';
            } else {
                els.spreadIcon.className = 'ph ph-file text-sm text-stone-500';
                els.spreadText.textContent = '1-Page';
            }
            document.getElementById('prefSpread1')?.classList.toggle('active', state.spreadMode === 1);
            document.getElementById('prefSpread2')?.classList.toggle('active', state.spreadMode === 2);
        }

        // =========================================================================
        // 6B. MULTI-SEFER OPEN TABS, CHAVRUSA SPLIT-VIEW & DAF OVERVIEW MAP
        // =========================================================================
        function renderOpenSeforimTabs() {
            const bar = document.getElementById('openSeforimTabsBar');
            const container = document.getElementById('openTabsContainer');
            if (!bar || !container) return;

            if (state.openTabs.length <= 1) {
                bar.classList.add('hidden');
                bar.classList.remove('flex');
                return;
            }

            bar.classList.remove('hidden');
            bar.classList.add('flex');
            container.innerHTML = '';

            state.openTabs.forEach(tab => {
                const isActive = tab.id === state.seferId;
                const pill = document.createElement('div');
                pill.className = 'document-tab flex items-center gap-1.5 shrink-0';
                pill.classList.toggle('active', isActive);
                pill.innerHTML = `
                    <button type="button" class="document-tab-title truncate" dir="auto">${escapeHtml(tab.title)}</button>
                    <button type="button" class="btn-close-tab opacity-60 hover:opacity-100 text-stone-500" aria-label="Close tab"><i class="ph ph-x text-xs" aria-hidden="true"></i></button>
                `;
                const title = pill.querySelector('.document-tab-title');
                title.title = tab.title;
                if (isActive) title.setAttribute('aria-current', 'true');
                pill.querySelector('.btn-close-tab').setAttribute('aria-label', 'Close ' + tab.title);
                pill.addEventListener('click', async (e) => {
                    if (e.target.closest('.btn-close-tab')) {
                        e.stopPropagation();
                        state.openTabs = state.openTabs.filter(t => t.id !== tab.id);
                        if (isActive && state.openTabs.length > 0) {
                            const nextTab = state.openTabs[state.openTabs.length - 1];
                            await loadPdfFromBytes(nextTab.pdfBytes, nextTab.title, nextTab.id);
                        } else {
                            renderOpenSeforimTabs();
                        }
                        return;
                    }
                    if (!isActive) {
                        await loadPdfFromBytes(tab.pdfBytes, tab.title, tab.id);
                    }
                });
                container.appendChild(pill);
            });

            if (state.splitViewActive && state.splitSeferId) {
                populateSplitSeferSelector(state.splitSeferId);
            }
        }

        async function toggleChavrusaSplitView(forceState = null) {
            const nextState = forceState !== null ? forceState : !state.splitViewActive;
            if (nextState && state.readingMode === 'scroll') {
                state.readingMode = 'pages';
                updateReadingModeUI();
                savePreferences();
                saveSeferMetadata();
            }
            const splitPane = document.getElementById('chavrusaSplitPane');
            const splitBtn = document.getElementById('btnToggleSplitChavrusa');
            if (!splitPane) return;

            if (!nextState) {
                state.splitViewActive = false;
                splitPane.classList.add('hidden');
                splitPane.classList.remove('flex');
                if (splitBtn) splitBtn.classList.remove('bg-amber-50', 'border-amber-300', 'text-amber-900');
                return;
            }

            if (state.openTabs.length < 2) {
                showToast('Open a second PDF Sefer to view side-by-side.');
                return;
            }

            // Pick a companion Sefer different from the active main Sefer
            const companion = state.openTabs.find(t => t.id !== state.seferId) || state.openTabs[0];
            state.splitViewActive = true;
            splitPane.classList.remove('hidden');
            splitPane.classList.add('flex');
            if (splitBtn) splitBtn.classList.add('bg-amber-50', 'border-amber-300', 'text-amber-900');

            populateSplitSeferSelector(companion.id);
            await loadCompanionSplitSefer(companion.id);
        }

        function populateSplitSeferSelector(selectedId) {
            const sel = document.getElementById('splitSeferSelector');
            if (!sel) return;
            sel.innerHTML = '';
            state.openTabs.forEach(t => {
                const opt = document.createElement('option');
                opt.value = t.id;
                opt.textContent = t.title;
                if (t.id === selectedId) opt.selected = true;
                sel.appendChild(opt);
            });
        }

        async function loadCompanionSplitSefer(seferId) {
            const tab = state.openTabs.find(t => t.id === seferId);
            if (!tab || !tab.pdfBytes) return;
            state.splitSeferId = tab.id;
            state.splitCurrentPage = tab.currentPage || 1;

            const workerCopy = tab.pdfBytes.slice(0);
            state.splitPdfDoc = await pdfjsLib.getDocument({ data: workerCopy, ...pdfResourceOptions, isEvalSupported: false }).promise;
            state.splitTotalPages = state.splitPdfDoc.numPages;
            await renderCompanionSplitPage();
        }

        async function renderCompanionSplitPage() {
            if (!state.splitViewActive || !state.splitPdfDoc) return;
            const canvas = document.getElementById('splitPdfCanvas');
            const sheet = document.getElementById('splitPageSheet');
            const dafLbl = document.getElementById('splitDafLabel');
            if (!canvas || !sheet) return;

            const request = ++companionRenderRequest;
            const pdfDocument = state.splitPdfDoc;
            const pageNumber = state.splitCurrentPage;
            const zoom = state.zoom;
            const isCurrent = () => request === companionRenderRequest && state.splitViewActive
                && state.readingMode === 'pages' && state.splitPdfDoc === pdfDocument
                && state.splitCurrentPage === pageNumber && state.zoom === zoom;
            const frame = await rasterizePage(pdfDocument, pageNumber, pageScale(true) * zoom, isCurrent);
            if (!frame || !isCurrent()) return;
            commitPageBitmap(frame, sheet, canvas);

            if (dafLbl) {
                dafLbl.textContent = pageToDafLabel(state.splitCurrentPage);
            }
        }

        let dafGridFilter = 'all';

        function openDafOverviewGrid() {
            if (!state.pdfDoc) return;
            const modal = document.getElementById('dafGridModal');
            if (!modal) return;
            renderDafOverviewGrid();
            modal.classList.remove('hidden');
        }

        function renderDafOverviewGrid() {
            const container = document.getElementById('dafGridContainer');
            if (!container || !state.pdfDoc) return;
            container.innerHTML = '';

            let shownCount = 0;
            for (let p = 1; p <= state.totalPages; p++) {
                const isBm = state.bookmarks.some(b => b.page === p);
                const notesCount = state.haaros.filter(h => h.page === p).length;
                const hlCount = (state.highlights[p] || []).length;
                const isAnnotated = isBm || notesCount > 0 || hlCount > 0;

                if (dafGridFilter === 'annotated' && !isAnnotated) continue;
                shownCount++;

                const isCurrent = p === state.currentPage;
                const card = document.createElement('button');
                card.className = `p-3 rounded-xl border text-right transition flex flex-col justify-between gap-2 cursor-pointer ${
                    isCurrent
                        ? 'border-2 border-stone-900 bg-amber-50/50 shadow-sm'
                        : 'border-stone-200/90 hover:border-stone-400 bg-stone-50/60 hover:bg-white'
                }`;
                card.innerHTML = `
                    <div class="flex items-center justify-between w-full">
                        <span class="hebrew-serif text-sm font-bold text-stone-900">${pageToDafLabel(p)}</span>
                        ${isBm ? '<i class="ph-fill ph-bookmark-simple text-amber-700 text-xs"></i>' : `<span class="text-[10px] font-mono text-stone-400">#${p}</span>`}
                    </div>
                    <div class="flex items-center gap-1.5 text-[10px]">
                        ${notesCount > 0 ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">${notesCount} הערות</span>` : ''}
                        ${hlCount > 0 ? `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold">סומן</span>` : ''}
                        ${!isAnnotated ? `<span class="text-stone-400">עמוד ${p}</span>` : ''}
                    </div>
                `;
                card.addEventListener('click', () => {
                    document.getElementById('dafGridModal').classList.add('hidden');
                    goToPage(p);
                });
                container.appendChild(card);
            }

            if (shownCount === 0) {
                container.innerHTML = `<div class="col-span-full text-center py-10 text-xs text-stone-400">No annotated Dafim yet. Add a bookmark, highlight, or note to see them here.</div>`;
            }
        }

        // =========================================================================
        // 7. STUDY TOOLS: FREEHAND HIGHLIGHTER & MARGIN HA'AROS
        // =========================================================================
        function setTool(tool) {
            state.activeTool = tool;
            const tools = [
                { btn: els.btnToolRead, name: 'read' },
                { btn: els.btnToolHighlight, name: 'highlight' },
                { btn: els.btnToolNote, name: 'note' },
                { btn: document.getElementById('btnToolOcr'), name: 'ocr' }
            ];
            tools.forEach(({ btn, name }) => {
                if (!btn) return;
                btn.classList.toggle('active', name === tool);
                btn.setAttribute('aria-pressed', String(name === tool));
            });

            els.hlPalettePopover.classList.toggle('hidden', tool !== 'highlight');
            els.hlPalettePopover.classList.toggle('flex', tool === 'highlight');

            const ocrFloatingBar = document.getElementById('ocrFloatingBar');
            if (ocrFloatingBar) {
                ocrFloatingBar.classList.toggle('hidden', tool !== 'ocr');
                ocrFloatingBar.classList.toggle('flex', tool === 'ocr');
            }

            const hlPointer = tool === 'highlight' ? 'auto' : 'none';
            els.hlCanvasA.style.pointerEvents = hlPointer;
            els.hlCanvasB.style.pointerEvents = hlPointer;
            els.hlCanvasA.style.cursor = tool === 'highlight' ? 'crosshair' : 'default';
            els.hlCanvasB.style.cursor = tool === 'highlight' ? 'crosshair' : 'default';

            const ocrCanvasA = document.getElementById('ocrCanvasA');
            const ocrCanvasB = document.getElementById('ocrCanvasB');
            document.querySelectorAll('.otzar-scroll-ocr-layer').forEach(canvas => {
                canvas.style.pointerEvents = tool === 'ocr' ? 'auto' : 'none';
                canvas.style.cursor = tool === 'ocr' ? 'crosshair' : 'default';
            });
            document.querySelectorAll('.otzar-scroll-highlight-layer').forEach(canvas => {
                canvas.style.pointerEvents = tool === 'highlight' ? 'auto' : 'none';
                canvas.style.cursor = tool === 'highlight' ? 'crosshair' : 'default';
            });
            document.querySelectorAll('.otzar-scroll-page').forEach(page => {
                page.style.cursor = tool === 'note' ? 'copy' : 'default';
            });
            if (ocrCanvasA && ocrCanvasB) {
                const ocrPointer = tool === 'ocr' ? 'auto' : 'none';
                ocrCanvasA.style.pointerEvents = ocrPointer;
                ocrCanvasB.style.pointerEvents = ocrPointer;
                ocrCanvasA.style.cursor = tool === 'ocr' ? 'crosshair' : 'default';
                ocrCanvasB.style.cursor = tool === 'ocr' ? 'crosshair' : 'default';
            }

            const pinCursor = tool === 'note' ? 'copy' : 'default';
            els.pageSlotA.style.cursor = pinCursor;
            els.pageSlotB.style.cursor = pinCursor;
        }

        function updateHighlightStyle() {
            const rgb = state.highlightTint.slice(1).match(/../g).map(part => parseInt(part, 16));
            state.highlightColor = `rgba(${rgb.join(', ')}, ${state.highlightDensity / 100})`;
            els.highlightDensity.value = String(state.highlightDensity);
            els.highlightDensityValue.textContent = state.highlightDensity + '%';
            els.activeHlDot.style.backgroundColor = state.highlightColor;
            document.querySelectorAll('.hl-swatch').forEach(sw => {
                const selected = sw.dataset.dot === state.highlightTint;
                sw.classList.toggle('ring-2', selected);
                sw.classList.toggle('ring-stone-800', selected);
                sw.classList.toggle('opacity-60', !selected);
                sw.setAttribute('aria-pressed', String(selected));
            });
        }

        function redrawHighlightPage(page) {
            for (const canvas of document.querySelectorAll('#hlCanvasA, #hlCanvasB, .otzar-scroll-highlight-layer')) {
                if (Number(canvas.dataset.pageNumber) === page) drawHighlightsForSlot(page, canvas);
            }
        }

        async function undoLastHighlight() {
            if (!state.pdfDoc) return;
            if (activeHighlightDrawing) {
                const page = activeHighlightDrawing.pageNum;
                activeHighlightDrawing = null;
                redrawHighlightPage(page);
                return;
            }
            // Find the most recent surviving stroke, including strokes on a
            // different page. Old saves without order still undo on the visible page.
            let target = null;
            for (const [page, strokes] of Object.entries(state.highlights)) {
                if (!strokes?.length) continue;
                const index = strokes.length - 1;
                const order = Number(strokes[index].order) || 0;
                if (order > (target?.order || 0)) target = { page: Number(page), index, order };
            }
            if (!target) {
                const visible = [state.currentPage];
                if (state.readingMode === 'pages' && state.spreadMode === 2) visible.push(state.currentPage + 1);
                for (const page of visible) {
                    const strokes = state.highlights[page];
                    if (strokes?.length) { target = { page, index: strokes.length - 1 }; break; }
                }
            }
            if (!target) return;
            const strokes = state.highlights[target.page];
            strokes.splice(target.index, 1);
            if (!strokes.length) delete state.highlights[target.page];
            redrawHighlightPage(target.page);
            renderHaarosList();
            if (!await saveSeferMetadata()) showToast('Could not save study data. Export a backup before closing.');
            else showToast('Undid last highlight');
        }

        let activeHighlightDrawing = null;
        let highlightGlobalListenersAttached = false;

        function attachHighlighterEvents(hlCanvas) {
            const getNormCoords = (e, canvas) => {
                const point = e.touches?.[0] || e.changedTouches?.[0] || e;
                const rect = canvas.getBoundingClientRect();
                return {
                    x: Math.min(1, Math.max(0, (point.clientX - rect.left) / Math.max(1, rect.width))),
                    y: Math.min(1, Math.max(0, (point.clientY - rect.top) / Math.max(1, rect.height))),
                    shiftKey: Boolean(e.shiftKey)
                };
            };

            const startDraw = (e) => {
                if (state.activeTool !== 'highlight' || (e.type === 'mousedown' && e.button !== 0)) return;
                e.preventDefault();
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                const pt = getNormCoords(e, hlCanvas);
                activeHighlightDrawing = {
                    canvas: hlCanvas,
                    pageNum: parseInt(hlCanvas.dataset.pageNumber || state.currentPage, 10),
                    currentStroke: {
                        color: state.highlightColor,
                        size: 0.022,
                        points: [{ x: pt.x, y: pt.y }]
                    }
                };
            };

            hlCanvas.addEventListener('mousedown', startDraw);
            hlCanvas.addEventListener('touchstart', startDraw, { passive: false });

            if (!highlightGlobalListenersAttached) {
                const moveDrawing = (e) => {
                    const drawing = activeHighlightDrawing;
                    if (!drawing || !drawing.currentStroke) return;
                    if (e.cancelable) e.preventDefault();
                    const pt = getNormCoords(e, drawing.canvas);
                    if (pt.shiftKey && drawing.currentStroke.points.length > 0) {
                        pt.y = drawing.currentStroke.points[0].y;
                    }
                    drawing.currentStroke.points.push({ x: pt.x, y: pt.y });
                    drawHighlightsForSlot(drawing.pageNum, drawing.canvas, drawing.currentStroke);
                };

                const finishDrawing = () => {
                    const drawing = activeHighlightDrawing;
                    if (!drawing || !drawing.currentStroke) return;
                    activeHighlightDrawing = null;
                    drawing.currentStroke.order = ++state.highlightSequence;
                    if (!state.highlights[drawing.pageNum]) state.highlights[drawing.pageNum] = [];
                    state.highlights[drawing.pageNum].push(drawing.currentStroke);
                    drawHighlightsForSlot(drawing.pageNum, drawing.canvas);
                    void saveSeferMetadata();
                };

                window.addEventListener('mousemove', moveDrawing);
                window.addEventListener('touchmove', moveDrawing, { passive: false });
                window.addEventListener('mouseup', finishDrawing);
                window.addEventListener('touchend', finishDrawing);
                window.addEventListener('touchcancel', finishDrawing);
                highlightGlobalListenersAttached = true;
            }
        }

        function drawHighlightsForSlot(pageNum, canvas, activeStroke = null) {
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            const strokes = [...(state.highlights[pageNum] || [])];
            if (activeStroke) strokes.push(activeStroke);

            strokes.forEach(stroke => {
                if (!stroke.points || stroke.points.length === 0) return;
                ctx.save();
                ctx.strokeStyle = stroke.color;
                ctx.lineWidth = Math.max(12, canvas.height * (stroke.size || 0.022));
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.beginPath();
                stroke.points.forEach((pt, idx) => {
                    const px = pt.x * canvas.width;
                    const py = pt.y * canvas.height;
                    if (idx === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                });
                if (stroke.points.length === 1) {
                    ctx.lineTo(stroke.points[0].x * canvas.width + 0.5, stroke.points[0].y * canvas.height);
                }
                ctx.stroke();
                ctx.restore();
            });
        }

        async function persistAnnotationEdit(pages, successMessage) {
            const saved = saveSeferMetadata();
            renderHaarosList();
            if (state.readingMode === 'scroll') {
                for (const page of pages) renderContinuousPageLayers(page);
            } else if (pages.length) {
                void renderSpread();
            }
            if (!await saved) {
                showToast('Could not save study data. Keep this window open and export a backup.');
            } else if (successMessage) {
                showToast(successMessage);
            }
        }

        function attachPinPlacementEvents(slotEl, hlCanvas) {
            slotEl.addEventListener('click', (e) => {
                if (state.activeTool !== 'note') return;
                if (e.target.closest('.haarah-pin, button, input, select, textarea, #chavrusaSplitPane')) return;
                e.preventDefault();

                const rect = slotEl.getBoundingClientRect();
                const normX = Math.min(0.96, Math.max(0.04, (e.clientX - rect.left) / rect.width));
                const normY = Math.min(0.96, Math.max(0.04, (e.clientY - rect.top) / rect.height));
                const pageNum = parseInt(hlCanvas.dataset.pageNumber || state.currentPage, 10);

                openPinNoteModal({ page: pageNum, x: normX, y: normY });
            });
        }

        function openPinNoteModal(coords, existingNote = null) {
            state.pendingPinCoords = coords;
            state.editingNoteId = existingNote ? existingNote.id : null;

            const pagePins = state.haaros.filter(h => h.page === coords.page && h.x !== null);
            const pinIndex = existingNote ? (pagePins.findIndex(p => p.id === existingNote.id) + 1) : (pagePins.length + 1);
            els.modalPinBadge.textContent = numberToHebrewGematria(pinIndex);

            els.modalPinTextarea.value = existingNote ? existingNote.text : '';
            els.btnDeletePinNote.classList.toggle('hidden', !existingNote);
            els.pinNoteModal.classList.remove('hidden');
            setTimeout(() => els.modalPinTextarea.focus(), 50);
        }

        function renderPinsForSlot(pageNum, pinsLayer) {
            pinsLayer.innerHTML = '';
            const pagePins = state.haaros.filter(h => h.page === pageNum && h.x !== null && h.y !== null);
            pagePins.forEach((note, idx) => {
                const pin = document.createElement('div');
                pin.className = 'haarah-pin pointer-events-auto';
                pin.style.left = `${note.x * 100}%`;
                pin.style.top = `${note.y * 100}%`;
                pin.textContent = numberToHebrewGematria(idx + 1);
                pin.title = note.text;
                pin.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openPinNoteModal({ page: note.page, x: note.x, y: note.y }, note);
                });
                pinsLayer.appendChild(pin);
            });
        }

        // =========================================================================
        // 8. SIDEBARS: RECENTS, BOOKMARKS, HA'AROS & FULL-TEXT INDEXER
        // =========================================================================
        async function renderRecentsList() {
            const recents = await getAllRecents();
            els.recentsList.innerHTML = '';

            if (recents.length === 0) {
                els.recentsList.innerHTML = `
                    <div class="text-center py-8 px-3 text-xs text-stone-400">
                        No recent Seforim yet. Open a PDF to save it in this browser.
                    </div>
                `;
                return;
            }

            recents.forEach(item => {
                const isActive = item.id === state.seferId;
                const dafStr = pageToDafLabel(item.lastPage || 1);
                const card = document.createElement('div');
                card.className = `group p-2.5 rounded-lg cursor-pointer transition flex items-center justify-between gap-2 ${
                    isActive ? 'bg-stone-100 text-stone-900 font-medium' : 'hover:bg-stone-50 text-stone-700'
                }`;
                const safeTitle = escapeHtml(item.title);
                card.innerHTML = `
                    <div class="min-w-0 flex-1">
                        <div class="hebrew-serif text-sm truncate" dir="auto">${safeTitle}</div>
                        <div class="flex items-center gap-2 text-[11px] text-stone-400 mt-0.5">
                            <span class="hebrew-serif text-amber-800 font-medium">${dafStr}</span>
                            <span>•</span>
                            <span>Page ${item.lastPage || 1} of ${item.totalPages || '?'}</span>
                        </div>
                    </div>
                    <button class="btn-del-recent opacity-0 group-hover:opacity-100 p-1 text-stone-400 hover:text-red-600 transition" title="Remove">
                        <i class="ph ph-trash text-xs"></i>
                    </button>
                `;

                card.addEventListener('click', async (e) => {
                    if (e.target.closest('.btn-del-recent')) {
                        e.stopPropagation();
                        await deleteRecentSefer(item.id);
                        return;
                    }
                    if (item.pdfBytes) {
                        await loadPdfFromBytes(item.pdfBytes, item.title, item.id);
                    } else {
                        showToast('Please re-select this PDF from your computer.');
                    }
                });

                els.recentsList.appendChild(card);
            });
        }

        function toggleBookmarkOnCurrentPage(targetPage = null) {
            if (!state.pdfDoc) return;
            const page = targetPage || state.currentPage;
            const existingIdx = state.bookmarks.findIndex(b => b.page === page);

            let message;
            if (existingIdx >= 0) {
                state.bookmarks.splice(existingIdx, 1);
                message = `Removed bookmark (${pageToDafLabel(page)})`;
            } else {
                state.bookmarks.push({
                    id: `bm_${Date.now()}`,
                    page,
                    label: pageToDafLabel(page),
                    createdAt: Date.now()
                });
                state.bookmarks.sort((a, b) => a.page - b.page);
                message = `Bookmarked ${pageToDafLabel(page)}`;
            }
            renderBookmarksList();
            void persistAnnotationEdit([], message);
        }

        function renderBookmarksList() {
            els.bookmarksList.innerHTML = '';
            if (!state.pdfDoc || state.bookmarks.length === 0) {
                els.bookmarksList.innerHTML = `
                    <div class="text-center py-8 px-3 text-xs text-stone-400">
                        No bookmarks saved in this Sefer. Press <kbd class="kbd-cap">Ctrl+D</kbd> to bookmark a Daf.
                    </div>
                `;
                return;
            }

            state.bookmarks.forEach(bm => {
                const row = document.createElement('div');
                row.className = 'group p-2.5 rounded-lg hover:bg-stone-50 flex items-center justify-between cursor-pointer transition';
                const safeLabel = escapeHtml(bm.label);
                row.innerHTML = `
                    <div class="flex items-center gap-2.5 min-w-0">
                        <i class="ph-fill ph-bookmark-simple text-amber-700 text-sm"></i>
                        <div class=" truncate">
                            <div class="hebrew-serif text-sm font-semibold text-stone-800">${safeLabel}</div>
                            <div class="text-[11px] text-stone-400">Page ${bm.page}</div>
                        </div>
                    </div>
                    <button class="btn-del-bm opacity-0 group-hover:opacity-100 text-stone-400 hover:text-red-600 p-1">
                        <i class="ph ph-x text-xs"></i>
                    </button>
                `;
                row.addEventListener('click', (e) => {
                    if (e.target.closest('.btn-del-bm')) {
                        e.stopPropagation();
                        state.bookmarks = state.bookmarks.filter(x => x.id !== bm.id);
                        renderBookmarksList();
                        void persistAnnotationEdit([]);
                        return;
                    }
                    goToPage(bm.page);
                });
                els.bookmarksList.appendChild(row);
            });
        }

        async function renderPdfOutline(forceRebuild = false) {
            const outlineEl = document.getElementById('outlineList');
            if (!outlineEl || !state.pdfDoc) return;
            const fingerprint = state.pdfDoc.fingerprints?.[0] || null;
            const saved = !forceRebuild
                && state.chapterIndex?.fingerprint === fingerprint
                && state.chapterIndex?.version === window.ChapterIndexer?.version
                ? state.chapterIndex : null;
            outlineEl.innerHTML = '';
            const header = document.createElement('div');
            header.className = 'sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-stone-100 px-2 py-2 flex items-center justify-between gap-2';
            const status = document.createElement('span');
            status.className = 'text-[10px] text-stone-400';
            status.textContent = saved
                ? (saved.source === 'pdf-outline' ? 'תוכן מקורי מה־PDF' : 'תוכן שזוהה אוטומטית')
                : 'טוען תוכן עניינים מה־PDF…';
            const rebuild = document.createElement('button');
            rebuild.type = 'button';
            rebuild.className = 'text-[10px] font-semibold text-amber-800 hover:text-amber-950 px-2 py-1 rounded hover:bg-amber-50';
            rebuild.textContent = 'רענן';
            rebuild.addEventListener('click', () => renderPdfOutline(true));
            header.append(status, rebuild);
            const list = document.createElement('div');
            list.className = 'p-2 space-y-0.5';
            outlineEl.append(header, list);

            const renderEntries = entries => {
                list.innerHTML = '';
                if (!entries?.length) {
                    const empty = document.createElement('div');
                    empty.className = 'text-center py-8 px-3 text-xs text-stone-400';
                    empty.textContent = 'אין תוכן עניינים מובנה בקובץ זה.';
                    list.appendChild(empty);
                    return;
                }
                entries.forEach(entry => {
                    const row = document.createElement('button');
                    row.type = 'button';
                    row.className = 'w-full text-right p-2 rounded-lg hover:bg-stone-100 transition flex items-center justify-between gap-2 text-xs text-stone-700 hebrew-serif';
                    row.style.paddingRight = `${Math.min((entry.depth || 0) * 12, 36) + 8}px`;
                    row.dir = 'auto';
                    const title = document.createElement('span');
                    title.className = 'truncate font-medium';
                    title.textContent = entry.title;
                    const page = document.createElement('span');
                    page.className = 'text-[10px] text-stone-400 shrink-0';
                    page.textContent = String(entry.page);
                    row.append(title, page);
                    row.addEventListener('click', () => goToPage(entry.page));
                    list.appendChild(row);
                });
            };

            if (saved) {
                renderEntries(saved.entries);
                return;
            }
            if (!window.ChapterIndexer?.build) {
                status.textContent = 'מנוע תוכן העניינים לא נטען';
                return;
            }
            const targetPdfDoc = state.pdfDoc;
            const targetSeferId = state.seferId;
            let buildPromise = state.chapterIndexPromise;
            if (!buildPromise) {
                buildPromise = window.ChapterIndexer.build(targetPdfDoc);
                state.chapterIndexPromise = buildPromise;
            }
            try {
                const result = await buildPromise;
                if (state.pdfDoc !== targetPdfDoc || state.seferId !== targetSeferId) return;
                state.chapterIndex = { ...result, fingerprint, generatedAt: Date.now() };
                await saveSeferMetadata();
                if (state.pdfDoc !== targetPdfDoc || state.seferId !== targetSeferId) return;
                status.textContent = result.source === 'pdf-outline'
                    ? 'תוכן מקורי מה־PDF'
                    : 'אין תוכן עניינים מובנה';
                renderEntries(result.entries);
            } catch (error) {
                if (state.pdfDoc === targetPdfDoc && state.seferId === targetSeferId) {
                    console.error('Chapter indexing failed:', error);
                    status.textContent = 'לא ניתן היה לבנות תוכן עניינים';
                }
            } finally {
                if (state.chapterIndexPromise === buildPromise) state.chapterIndexPromise = null;
            }
        }

        function applyTrimMarginsUI() {
            els.pageSlotA.classList.toggle('trim-margins', Boolean(state.trimMargins));
            els.pageSlotB.classList.toggle('trim-margins', Boolean(state.trimMargins));
            document.querySelectorAll('#continuousPdfViewer .page').forEach(page => {
                page.classList.toggle('trim-margins', Boolean(state.trimMargins));
            });
            const btn = document.getElementById('btnTrimMargins');
            if (btn) {
                btn.className = state.trimMargins
                    ? 'text-[11px] font-semibold text-amber-900 bg-amber-100/90 px-1.5 py-0.5 rounded transition'
                    : 'text-[11px] font-medium text-stone-500 hover:text-stone-900 px-1.5 py-0.5 rounded hover:bg-stone-100 transition';
            }
        }

        function renderHaarosList() {
            els.notesCountBadge.textContent = state.haaros.length;
            els.haarosList.innerHTML = '';

            if (!state.pdfDoc) {
                els.haarosList.innerHTML = `<div class="text-center py-8 text-xs text-stone-400">Open a Sefer to record Ha'aros.</div>`;
                return;
            }

            const visiblePages = [state.currentPage];
            if (state.spreadMode === 2 && state.currentPage + 1 <= state.totalPages) {
                visiblePages.push(state.currentPage + 1);
            }

            const filtered = state.notesFilter === 'page'
                ? state.haaros.filter(h => visiblePages.includes(h.page))
                : [...state.haaros].sort((a, b) => a.page - b.page);

            if (filtered.length === 0) {
                els.haarosList.innerHTML = `
                    <div class="text-center py-8 px-4 text-xs text-stone-400">
                        ${state.notesFilter === 'page' ? 'No notes on this Daf yet.' : 'No notes in this Sefer yet.'}
                    </div>
                `;
                return;
            }

            filtered.forEach(note => {
                const card = document.createElement('div');
                card.className = 'p-3 rounded-lg bg-stone-50 border border-stone-200/70 hover:border-stone-300 transition space-y-1.5';
                const dafLabel = pageToDafLabel(note.page);
                const safeText = escapeHtml(note.text);
                card.innerHTML = `
                    <div class="flex items-center justify-between">
                        <button class="btn-jump-note text-xs font-bold text-amber-900 hebrew-serif hover:underline">
                            ${dafLabel} (עמ׳ ${note.page})
                        </button>
                        <button class="btn-del-note text-stone-400 hover:text-red-600 p-0.5" title="Delete Note">
                            <i class="ph ph-trash text-xs"></i>
                        </button>
                    </div>
                    <p class="hebrew-serif text-sm text-stone-800 whitespace-pre-wrap leading-relaxed" dir="auto">${safeText}</p>
                `;

                card.querySelector('.btn-jump-note').addEventListener('click', () => goToPage(note.page));
                card.querySelector('.btn-del-note').addEventListener('click', () => {
                    state.haaros = state.haaros.filter(h => h.id !== note.id);
                    void persistAnnotationEdit([note.page]);
                });

                els.haarosList.appendChild(card);
            });
        }

        // =========================================================================
        // 9. SPECIALIZED HEBREW SEFORIM OCR SUITE (300-DPI + HYBRID + RASHI + RIVOK)
        // =========================================================================
        let tesseractWorkers = {};
        let customTrainedDataBytes = null;
        let selectedOcrEngine = 'heb_best';
        if (window.desktopAPI && !['otzaria_hybrid', 'heb_best', 'heb_rivok', 'heocr_literature', 'heocr_phist', 'heocr_pointed', 'heb_rashi', 'heb_combined'].includes(selectedOcrEngine)) selectedOcrEngine = 'heb_best';
        let lastOcrSourceCanvas = null;
        let lastOcrLogicalCanvas = null;
        let lastOcrSelectionRect = null;
        let lastOcrPageNumber = null;

        const desktopTessdataPath = new URL('./desktop/vendor/tessdata/', import.meta.url).href;
        const OPEN_SOURCE_OCR_MODELS = {
            heb_best: {
                lang: 'heb',
                langPath: window.desktopAPI ? desktopTessdataPath : 'https://cdn.jsdelivr.net/gh/tesseract-ocr/tessdata_best@main',
                gzip: !window.desktopAPI,
                label: 'Standard Hebrew OCR'
            },
            eng_best: {
                lang: 'eng', langPath: desktopTessdataPath, gzip: false,
                label: 'English OCR'
            },
            heb_eng: {
                lang: ['heb', 'eng'], langPath: desktopTessdataPath, gzip: false,
                label: 'Hebrew + English OCR'
            },
            heocr_literature: {
                lang: 'heocr_literature',
                langPath: window.desktopAPI ? desktopTessdataPath : 'https://huggingface.co/HeOCR/heocr-literature-measured/resolve/v1.0',
                gzip: false,
                label: 'HeOCR Literature v1.0 — modern Hebrew book print'
            },
            heocr_phist: {
                lang: 'phist_v2',
                langPath: window.desktopAPI ? desktopTessdataPath : 'https://huggingface.co/HeOCR/heocr-p-hist-measured/resolve/v1.1',
                gzip: false,
                label: 'HeOCR P-hist v1.1 — historical Hebrew print'
            },
            heocr_pointed: {
                lang: 'heocr_pointed',
                langPath: window.desktopAPI ? desktopTessdataPath : 'https://huggingface.co/HeOCR/heocr-pointed-measured/resolve/v1.0',
                gzip: false,
                label: 'HeOCR pointed v1.0 — vowelled Hebrew print'
            },
            heb_rivok: {
                lang: 'heb_rivok',
                langPath: window.desktopAPI ? desktopTessdataPath : 'https://cdn.jsdelivr.net/gh/RivoksLab/tesseract-heb-rivok@v2.0/tessdata',
                gzip: false,
                label: 'Rivok 2.0 — old Hebrew print'
            },
            heb_rashi: {
                lang: window.desktopAPI ? 'DictaRashi' : 'heb_rashi',
                langPath: window.desktopAPI ? desktopTessdataPath : 'https://cdn.jsdelivr.net/gh/AvtechScientific/Rashi-Script-Tesseract@master',
                gzip: false,
                label: 'DictaRashi — Rashi & Tosafos script'
            },
            heb_combined: {
                lang: window.desktopAPI ? ['heb', 'DictaRashi'] : ['heb', 'heb_rashi'],
                langPath: window.desktopAPI ? desktopTessdataPath : 'https://cdn.jsdelivr.net/gh/AvtechScientific/Rashi-Script-Tesseract@master',
                gzip: false,
                label: 'Mixed Hebrew and Rashi'
            }
        };

        async function getOrCreateSeforimTesseractWorker(modelKey) {
            const statusSub = document.getElementById('ocrStatusSub');
            const progressBar = document.getElementById('ocrProgressBar');

            const logger = (m) => {
                if (documentOcrJob?.running) {
                    if (!documentOcrJob.cancelRequested && m.status === 'recognizing text') {
                        els.documentOcrProgressLabel.textContent = 'Page ' + documentOcrJob.current + ' — ' + Math.round((m.progress || 0) * 100) + '%';
                    }
                    return;
                }
                if (m.status === 'recognizing text' && progressBar) {
                    const pct = Math.max(15, Math.round((m.progress || 0) * 100));
                    progressBar.style.width = `${pct}%`;
                    if (statusSub) statusSub.textContent = `Recognizing text... ${pct}%`;
                } else if (m.status && statusSub) {
                    statusSub.textContent = `${m.status}...`;
                }
            };

            if (tesseractWorkers[modelKey]) return tesseractWorkers[modelKey];

            const cfg = OPEN_SOURCE_OCR_MODELS[modelKey] || OPEN_SOURCE_OCR_MODELS.heb_best;
            const worker = await Tesseract.createWorker(cfg.lang, 1, {
                langPath: cfg.langPath,
                gzip: window.desktopAPI ? false : cfg.gzip,
                ...(window.desktopAPI ? {
                    workerPath: new URL('./node_modules/tesseract.js/dist/worker.min.js', import.meta.url).href,
                    corePath: new URL('./node_modules/tesseract.js-core/', import.meta.url).href,
                    cacheMethod: 'write'
                } : {}),
                logger
            });

            tesseractWorkers[modelKey] = worker;
            return worker;
        }

        function cleanHebrewSeforimText(rawText) {
            if (!rawText) return '';
            const text = String(rawText);

            // Preserve the recognized source text; only normalize whitespace.
            return text
                .split('\n')
                .map(line => line.replace(/\s+/g, ' ').trim())
                .filter(line => line.length > 0)
                .join('\n');
        }

        // Tesseract's flat text can occasionally collapse spaces in Hebrew lines.
        // Its structured word boxes retain the segmentation, so rebuild each line
        // from word objects instead of trusting the flattened string.
        function reconstructOcrTextWithWordSpacing(data) {
            const lines = Array.isArray(data?.lines) ? data.lines : [];
            const rebuilt = lines.map(line => {
                const words = Array.isArray(line?.words) ? line.words : [];
                return words.map(word => String(word?.text || '').trim()).filter(Boolean).join(' ');
            }).filter(Boolean);
            return rebuilt.length ? rebuilt.join('\n') : String(data?.text || '');
        }

        function scoreHebrewOcrCandidate(text, confidence = 0) {
            const value = String(text || '').trim();
            if (!value) return 0;
            const compact = value.replace(/\s/g, '');
            const hebrew = (compact.match(/[\u05D0-\u05EA]/g) || []).length;
            const marks = (compact.match(/[\u0591-\u05C7]/g) || []).length;
            const hebrewRatio = (hebrew + marks) / Math.max(1, compact.length);
            const words = value.split(/\s+/).filter(Boolean);
            const plausibleWords = words.filter(word => /[\u05D0-\u05EA]/.test(word) && word.length <= 18).length;
            const wordRatio = plausibleWords / Math.max(1, words.length);
            const punctuationNoise = (compact.match(/[A-Za-z@#$%^*_+=<>~]/g) || []).length;
            const noiseRatio = punctuationNoise / Math.max(1, compact.length);
            return Math.max(0, Math.min(100, Number(confidence || 0) * 0.62 + hebrewRatio * 22 + wordRatio * 16 - noiseRatio * 35 + Math.min(4, words.length / 20)));
        }

        function isValidHebrewTextLayer(str) {
            if (!str) return false;
            const compact = String(str).replace(/\s+/g, '');
            if (compact.length < 4) return false;
            const hebrewMatches = compact.match(/[\u0590-\u05FF]/g) || [];
            const replacementChars = (compact.match(/\uFFFD/g) || []).length;
            return hebrewMatches.length >= 2
                && (hebrewMatches.length / compact.length) >= 0.35
                && (replacementChars / compact.length) < 0.01;
        }

        function isUsableEmbeddedPdfText(str) {
            const value = String(str || '').trim();
            const compact = value.replace(/\s+/g, '');
            if (compact.length < 12) return false;
            const words = value.split(/\s+/).filter(Boolean);
            const letters = compact.match(/[A-Za-z\u0590-\u05FF]/g) || [];
            const replacementChars = (compact.match(/\uFFFD/g) || []).length;
            return words.length >= 3
                && (letters.length / compact.length) >= 0.55
                && (replacementChars / compact.length) < 0.01;
        }

        function reverseVisualHebrewLine(str) {
            const mirrorMap = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' };
            const reversed = str.split('').reverse().map(ch => mirrorMap[ch] || ch).join('');
            return reversed.replace(/\d+/g, num => num.split('').reverse().join(''));
        }

        async function renderHighDpiPdfCrop(pageNumber, cropRect, fallbackCanvas, logicalCanvas) {
            const pad = 24;
            let pageAtOne = null;
            let targetScale = 300 / 72;
            if (state.pdfDoc && pageNumber) {
                try {
                    pageAtOne = await state.pdfDoc.getPage(pageNumber);
                    const baseViewport = pageAtOne.getViewport({ scale: 1 });
                    const pagePixelsAtOne = baseViewport.width * baseViewport.height;
                    const normW = (logicalCanvas && logicalCanvas.width) ? logicalCanvas.width : fallbackCanvas.width;
                    const normH = (logicalCanvas && logicalCanvas.height) ? logicalCanvas.height : fallbackCanvas.height;
                    const cropWidthRatio = cropRect ? Math.min(1, Math.max(0.01, cropRect.w / normW)) : 1;
                    const cropHeightRatio = cropRect ? Math.min(1, Math.max(0.01, cropRect.h / normH)) : 1;
                    const cropPixelsAtOne = pagePixelsAtOne * cropWidthRatio * cropHeightRatio;
                    // Target 300 DPI when possible, but cap both full-page and large selections at 16 megapixels.
                    targetScale = Math.min(300 / 72, Math.sqrt(16000000 / Math.max(1, cropPixelsAtOne)));
                } catch (error) {
                    console.warn('Could not inspect PDF page size for OCR:', error);
                }
            }

            if (state.pdfDoc && pageNumber) {
                try {
                    const page = pageAtOne || await state.pdfDoc.getPage(pageNumber);
                    const hiViewport = page.getViewport({ scale: targetScale });

                    const normW = (logicalCanvas && logicalCanvas.width) ? logicalCanvas.width : fallbackCanvas.width;
                    const normH = (logicalCanvas && logicalCanvas.height) ? logicalCanvas.height : fallbackCanvas.height;
                    const normX = cropRect ? (cropRect.x / normW) : 0;
                    const normY = cropRect ? (cropRect.y / normH) : 0;
                    const normCropW = cropRect ? (cropRect.w / normW) : 1;
                    const normCropH = cropRect ? (cropRect.h / normH) : 1;
                    const pageWidth = Math.max(1, Math.floor(hiViewport.width));
                    const pageHeight = Math.max(1, Math.floor(hiViewport.height));
                    const sx = Math.max(0, Math.min(pageWidth - 1, Math.floor(normX * pageWidth)));
                    const sy = Math.max(0, Math.min(pageHeight - 1, Math.floor(normY * pageHeight)));
                    const ex = Math.max(sx + 1, Math.min(pageWidth, Math.ceil((normX + normCropW) * pageWidth)));
                    const ey = Math.max(sy + 1, Math.min(pageHeight, Math.ceil((normY + normCropH) * pageHeight)));
                    // Never inflate a small selection to a 40px minimum: that reads
                    // pixels outside the user's rectangle and can capture neighboring words.
                    const sw = ex - sx;
                    const sh = ey - sy;

                    // Render directly into the crop-sized canvas. A small selection still gets 300 DPI
                    // without allocating a full-page 300-DPI bitmap first.
                    const outCanvas = document.createElement('canvas');
                    outCanvas.width = sw + pad * 2;
                    outCanvas.height = sh + pad * 2;
                    const outCtx = outCanvas.getContext('2d');
                    outCtx.fillStyle = '#ffffff';
                    outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
                    const cropViewport = page.getViewport({
                        scale: targetScale,
                        offsetX: pad - sx,
                        offsetY: pad - sy
                    });
                    await page.render({ canvasContext: outCtx, viewport: cropViewport }).promise;
                    return outCanvas;
                } catch (e) {
                    console.warn('High-DPI direct PDF render fallback:', e);
                }
            }

            const sx = cropRect ? Math.max(0, Math.floor(cropRect.x)) : 0;
            const sy = cropRect ? Math.max(0, Math.floor(cropRect.y)) : 0;
            const sw = cropRect ? Math.min(fallbackCanvas.width - sx, Math.floor(cropRect.w)) : fallbackCanvas.width;
            const sh = cropRect ? Math.min(fallbackCanvas.height - sy, Math.floor(cropRect.h)) : fallbackCanvas.height;

            const scaleFactor = 2.5;
            const outCanvas = document.createElement('canvas');
            outCanvas.width = Math.max(60, Math.floor(sw * scaleFactor)) + pad * 2;
            outCanvas.height = Math.max(60, Math.floor(sh * scaleFactor)) + pad * 2;
            const ctx = outCanvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(fallbackCanvas, sx, sy, sw, sh, pad, pad, outCanvas.width - pad * 2, outCanvas.height - pad * 2);
            return outCanvas;
        }

        async function extractEmbeddedPdfTextInRegion(pageNumber, cropRect, canvasWidth, canvasHeight) {
            if (!state.pdfDoc || !pageNumber) return '';
            try {
                const page = await state.pdfDoc.getPage(pageNumber);
                const viewport = page.getViewport({ scale: 1.0 });
                const textContent = await page.getTextContent();
                if (!textContent || !textContent.items || textContent.items.length === 0) return '';

                const normX1 = cropRect ? (cropRect.x / canvasWidth) : 0;
                const normY1 = cropRect ? (cropRect.y / canvasHeight) : 0;
                const normX2 = cropRect ? ((cropRect.x + cropRect.w) / canvasWidth) : 1;
                const normY2 = cropRect ? ((cropRect.y + cropRect.h) / canvasHeight) : 1;

                const matchedItems = [];
                for (const item of textContent.items) {
                    if (!item.str || !item.str.trim()) continue;
                    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
                    const fontSize = Math.hypot(tx[2], tx[3]) || 12;
                    const itemWidth = item.width || (item.str.length * fontSize * 0.55);

                    const itemLeft = Math.min(tx[4], tx[4] - itemWidth) / viewport.width;
                    const itemRight = Math.max(tx[4], tx[4] + itemWidth) / viewport.width;
                    const itemTop = (tx[5] - fontSize) / viewport.height;
                    const itemBottom = (tx[5] + fontSize * 0.35) / viewport.height;

                    // Include a PDF text item only when its center is inside the
                    // exact selection. A percentage-based safety margin was pulling
                    // adjacent words from outside the visible box.
                    const centerX = (itemLeft + itemRight) / 2;
                    const centerY = (itemTop + itemBottom) / 2;
                    const centerInsideSelection = centerX >= normX1 && centerX <= normX2
                        && centerY >= normY1 && centerY <= normY2;

                    if (centerInsideSelection) {
                        matchedItems.push({ str: item.str, x: tx[4], y: tx[5] });
                    }
                }

                if (matchedItems.length === 0) return '';

                matchedItems.sort((a, b) => {
                    if (Math.abs(a.y - b.y) > 7) return a.y - b.y;
                    return b.x - a.x;
                });

                const lines = [];
                let currentLine = [];
                let lastY = null;
                for (const it of matchedItems) {
                    if (lastY !== null && Math.abs(it.y - lastY) > 7) {
                        lines.push(currentLine.map(x => x.str).join(' '));
                        currentLine = [];
                    }
                    currentLine.push(it);
                    lastY = it.y;
                }
                if (currentLine.length > 0) {
                    lines.push(currentLine.map(x => x.str).join(' '));
                }

                let rawJoined = lines.join('\n').trim();
                const words = rawJoined.split(/\s+/);
                const sofitStartCount = words.filter(w => /^[ךםןףץ]/.test(w)).length;
                if (words.length >= 2 && (sofitStartCount / words.length) > 0.22) {
                    rawJoined = lines
                        .map(line => reverseVisualHebrewLine(line))
                        .join('\n');
                }

                return cleanHebrewSeforimText(rawJoined);
            } catch (e) {
                return '';
            }
        }

        async function tryWindowsNativeMediaOcr(croppedCanvas) {
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 900);
                const base64Png = croppedCanvas.toDataURL('image/png').split(',')[1];
                const res = await fetch('http://127.0.0.1:49172/ocr', {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain' },
                    body: base64Png,
                    signal: controller.signal
                });
                clearTimeout(timeoutId);
                if (res.ok) {
                    const text = await res.text();
                    return text ? text.trim() : '';
                }
            } catch (e) {}
            return '';
        }

        function preprocessSeforimCanvas(hiDpiCanvas, filterMode = 'adaptive', contrast = 65) {
            if (filterMode === 'original') return hiDpiCanvas;
            const w = hiDpiCanvas.width;
            const h = hiDpiCanvas.height;
            const outCanvas = document.createElement('canvas');
            outCanvas.width = w;
            outCanvas.height = h;
            const ctx = outCanvas.getContext('2d');
            ctx.drawImage(hiDpiCanvas, 0, 0);

            const imgData = ctx.getImageData(0, 0, w, h);
            const data = imgData.data;
            const gray = new Uint8Array(w * h);

            for (let i = 0, p = 0; i < data.length; i += 4, p++) {
                gray[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
            }

            if (filterMode === 'contrast') {
                // Robust automatic black and white points, without harsh binarization.
                // A small percentile rejects isolated scanner specks. Keep gray edge
                // detail rather than forcing all strokes to black or white.
                const histogram = new Uint32Array(256);
                for (const lum of gray) histogram[lum]++;
                const percentile = fraction => {
                    let count = 0;
                    for (let v = 0; v < 256; v++) {
                        count += histogram[v];
                        if (count >= gray.length * fraction) return v;
                    }
                    return 255;
                };
                const black = percentile(0.005), white = percentile(0.95);
                const span = Math.max(12, white - black);
                const strength = Math.max(0, Math.min(100, Number(contrast) || 0)) / 100;
                for (let p = 0; p < gray.length; p++) {
                    const lum = gray[p];
                    const stretched = white - black < 12 ? lum : Math.max(0, Math.min(255, (lum - black) * 255 / span));
                    const v = Math.round(lum + (stretched - lum) * strength);
                    data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = v;
                }
            } else if (filterMode === 'soft') {
                for (let p = 0; p < gray.length; p++) {
                    const lum = gray[p];
                    let v;
                    if (lum > 205) v = 255;
                    else if (lum < 75) v = 0;
                    else v = Math.round(((lum - 75) / 130) * 255);
                    const idx = p * 4;
                    data[idx] = data[idx + 1] = data[idx + 2] = v;
                }
            } else {
                const integral = new Float64Array((w + 1) * (h + 1));
                for (let y = 1; y <= h; y++) {
                    let rowSum = 0;
                    for (let x = 1; x <= w; x++) {
                        rowSum += gray[(y - 1) * w + (x - 1)];
                        integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + rowSum;
                    }
                }

                const radius = Math.max(16, Math.round(Math.min(w, h) * 0.035));
                const bin = new Uint8Array(w * h);

                for (let y = 0; y < h; y++) {
                    const y1 = Math.max(0, y - radius);
                    const y2 = Math.min(h - 1, y + radius);
                    for (let x = 0; x < w; x++) {
                        const x1 = Math.max(0, x - radius);
                        const x2 = Math.min(w - 1, x + radius);
                        const count = (x2 - x1 + 1) * (y2 - y1 + 1);
                        const sum = integral[(y2 + 1) * (w + 1) + (x2 + 1)]
                                  - integral[y1 * (w + 1) + (x2 + 1)]
                                  - integral[(y2 + 1) * (w + 1) + x1]
                                  + integral[y1 * (w + 1) + x1];
                        const localMean = sum / count;
                        const lum = gray[y * w + x];
                        bin[y * w + x] = (lum < localMean * 0.90 && lum < 215) ? 0 : 255;
                    }
                }

                if (filterMode === 'sharpen') {
                    for (let y = 1; y < h - 1; y++) {
                        for (let x = 1; x < w - 1; x++) {
                            const p = y * w + x;
                            let isInk = bin[p] === 0;
                            if (!isInk && (bin[p - 1] === 0 && bin[p + 1] === 0)) {
                                isInk = true;
                            }
                            const v = isInk ? 0 : 255;
                            const idx = p * 4;
                            data[idx] = data[idx + 1] = data[idx + 2] = v;
                        }
                    }
                } else {
                    for (let p = 0; p < bin.length; p++) {
                        const lum = gray[p];
                        const v = bin[p] === 0 ? Math.max(0, Math.round(lum * 0.35)) : 255;
                        const idx = p * 4;
                        data[idx] = data[idx + 1] = data[idx + 2] = v;
                    }
                }
            }

            ctx.putImageData(imgData, 0, 0);
            return outCanvas;
        }

        function prepareOcrInput(raw, modelKey, hybrid = false) {
            // Automatic contrast: estimate levels on a small copy and only
            // stretch genuinely faded scans. Keep normal scans on their
            // model-specific path, especially pointed and specialist fonts.
            const sample = document.createElement('canvas');
            const scale = Math.min(1, 900 / Math.max(raw.width, raw.height));
            sample.width = Math.max(1, Math.round(raw.width * scale));
            sample.height = Math.max(1, Math.round(raw.height * scale));
            const ctx = sample.getContext('2d', { willReadFrequently: true });
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, sample.width, sample.height);
            ctx.drawImage(raw, 0, 0, sample.width, sample.height);
            const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
            const histogram = new Uint32Array(256);
            for (let i = 0; i < pixels.length; i += 4) {
                histogram[Math.round(.299 * pixels[i] + .587 * pixels[i + 1] + .114 * pixels[i + 2])]++;
            }
            const percentile = fraction => {
                let count = 0;
                for (let v = 0; v < 256; v++) {
                    count += histogram[v];
                    if (count >= pixels.length / 4 * fraction) return v;
                }
                return 255;
            };
            const ink = percentile(.005), paper = percentile(.95);
            const span = paper - ink;
            if (span >= 12 && (ink > 80 || paper < 210) && span < 180) {
                return preprocessSeforimCanvas(raw, 'contrast', 100);
            }
            const filter = ['heocr_literature', 'heocr_phist', 'heocr_pointed', 'eng_best', 'heb_eng'].includes(modelKey)
                ? 'original' : hybrid ? 'soft' : 'adaptive';
            return preprocessSeforimCanvas(raw, filter);
        }

        function orderedOcrRegions(raw, processed, modelKey) {
            // Use the original layout first; faint scans can benefit from contrast.
            const regions = detectHebrewOcrColumns(raw) || (processed !== raw ? detectHebrewOcrColumns(processed) : null);
            return regions && modelKey === 'eng_best' ? regions.reverse() : regions;
        }

        function scoreOcrCandidate(modelKey, text, confidence) {
            return modelKey === 'eng_best' || modelKey === 'heb_eng'
                ? (text.trim() ? Number(confidence) || 0 : 0)
                : scoreHebrewOcrCandidate(text, confidence);
        }

        // Conservative two-column detector inspired by the layout-first PDF+OCR workflow.
        function hasReliableTwoColumnComponents(gray, width, height, threshold, gutterX) {
            const total = width * height;
            const visited = new Uint8Array(total);
            const stack = new Int32Array(total);
            const componentHeights = [];
            let leftComponents = 0, rightComponents = 0;
            let minTextY = height, maxTextY = 0;

            for (let start = 0; start < total; start++) {
                if (visited[start] || gray[start] >= threshold) continue;
                let stackSize = 0;
                stack[stackSize++] = start;
                visited[start] = 1;
                let minX = width, maxX = 0, minY = height, maxY = 0, pixels = 0;

                while (stackSize > 0) {
                    const index = stack[--stackSize];
                    const x = index % width;
                    const y = (index - x) / width;
                    pixels++;
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;

                    for (let dy = -1; dy <= 1; dy++) {
                        const yy = y + dy;
                        if (yy < 0 || yy >= height) continue;
                        for (let dx = -1; dx <= 1; dx++) {
                            if (dx === 0 && dy === 0) continue;
                            const xx = x + dx;
                            if (xx < 0 || xx >= width) continue;
                            const next = yy * width + xx;
                            if (!visited[next] && gray[next] < threshold) {
                                visited[next] = 1;
                                stack[stackSize++] = next;
                            }
                        }
                    }
                }

                const componentWidth = maxX - minX + 1;
                const componentHeight = maxY - minY + 1;
                const longRule = (componentHeight > height * 0.25 && componentWidth <= Math.max(6, width * 0.01))
                    || componentHeight > height * 0.6;
                const speck = componentWidth * componentHeight <= 4 && pixels <= 2;
                const largeBlob = pixels > total * 0.001;
                if (longRule || speck || largeBlob || componentHeight < 3) continue;

                componentHeights.push(componentHeight);
                if ((minX + maxX) / 2 < gutterX) leftComponents++;
                else rightComponents++;
                minTextY = Math.min(minTextY, minY);
                maxTextY = Math.max(maxTextY, maxY);
            }

            if (leftComponents < 20 || rightComponents < 20 || componentHeights.length < 40) return false;
            componentHeights.sort((a, b) => a - b);
            const middle = Math.floor(componentHeights.length / 2);
            const medianHeight = componentHeights.length % 2
                ? componentHeights[middle]
                : (componentHeights[middle - 1] + componentHeights[middle]) / 2;
            return medianHeight > 0 && (maxTextY - minTextY + 1) >= medianHeight * 12;
        }

        function detectHebrewOcrColumns(source) {
            if (!source || source.width < 700 || source.height < 700) return null;
            const scale = Math.min(1, 1400 / Math.max(source.width, source.height));
            const width = Math.max(1, Math.round(source.width * scale));
            const height = Math.max(1, Math.round(source.height * scale));
            const canvas = document.createElement('canvas');
            canvas.width = width; canvas.height = height;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
            ctx.drawImage(source, 0, 0, width, height);
            const pixels = ctx.getImageData(0, 0, width, height).data;
            const histogram = new Uint32Array(256), gray = new Uint8Array(width * height);
            for (let i = 0, p = 0; i < pixels.length; i += 4, p++) {
                const v = Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
                gray[p] = v; histogram[v]++;
            }
            let count = 0, background = 255;
            for (let v = 0; v < 256; v++) { count += histogram[v]; if (count >= gray.length * 0.9) { background = v; break; } }
            const threshold = Math.min(175, Math.max(95, Math.round(background * 0.72)));
            const ink = new Float64Array(width), activeRows = new Uint8Array(height);
            for (let y = 0; y < height; y++) {
                const offset = y * width;
                for (let x = 0; x < width; x++) if (gray[offset + x] < threshold) { ink[x]++; activeRows[y] = 1; }
            }
            let active = 0;
            for (let y = 0; y < height; y++) active += activeRows[y];
            if (active < height * 0.12) return null;
            const smooth = new Float64Array(width);
            for (let x = 0; x < width; x++) {
                let total = 0, n = 0;
                for (let k = Math.max(0, x - 3); k <= Math.min(width - 1, x + 3); k++) { total += ink[k]; n++; }
                smooth[x] = total / n / Math.max(1, active);
            }
            const lo = Math.floor(width * 0.28), hi = Math.ceil(width * 0.72);
            let min = Infinity, cut = -1;
            for (let x = lo; x < hi; x++) if (smooth[x] < min) { min = smooth[x]; cut = x; }
            if (cut < 0 || !hasReliableTwoColumnComponents(gray, width, height, threshold, cut)) return null;
            const sample = Array.from(smooth.slice(lo, hi)).sort((a, b) => a - b);
            const typical = sample[Math.floor(sample.length * 0.55)] || 0;
            if (typical <= 0 || min > typical * 0.18) return null;
            let left = cut, right = cut + 1;
            while (left > lo && smooth[left - 1] <= typical * 0.24) left--;
            while (right < hi && smooth[right] <= typical * 0.24) right++;
            if (right - left < Math.max(3, Math.round(width * 0.006))) return null;
            const sideInk = (a, b) => {
                let sum = 0;
                for (let x = a; x < b; x++) sum += smooth[x];
                return sum / Math.max(1, b - a);
            };
            if (sideInk(Math.floor(width * 0.05), left) < typical * 0.42 ||
                sideInk(right, Math.ceil(width * 0.95)) < typical * 0.42) return null;
            const x = Math.round(((left + right) / 2) / scale);
            if (x < source.width * 0.32 || x > source.width * 0.68) return null;
            const margin = Math.round(source.width * 0.012);
            return [
                { x: x, y: 0, w: source.width - x - margin, h: source.height, label: 'right column' },
                { x: 0, y: 0, w: x - margin, h: source.height, label: 'left column' }
            ];
        }

        // Electron's smoke runner executes in the page's global script scope, while this
        // reader is an ES module. Expose only the pure layout detector for real runtime tests.
        if (window.desktopAPI) {
            Object.defineProperty(window, '__desktopTestHooks', {
                value: Object.freeze({ detectHebrewOcrColumns, reconstructOcrTextWithWordSpacing, prepareOcrInput, orderedOcrRegions }),
                configurable: false
            });
        }

        function cropOcrCanvas(source, rect) {
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(rect.w));
            canvas.height = Math.max(1, Math.floor(rect.h));
            canvas.getContext('2d').drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
            return canvas;
        }

        // Document OCR is explicit, sequential, offline, and never writes to the library index.
        // The original PDF is copied; Tesseract's invisible text-only pages are embedded
        // over the original content using PDF.js's inverse viewport transform.
        let documentOcrJob = null;
        let documentOcrDialogPdf = null;
        let pageOcrRunning = false;
        let documentOcrSaving = false;

        async function recognizeSeforimRaster(modelKey, inputCanvas, pageSegMode, cropRect, searchable = false) {
            const meta = OPEN_SOURCE_OCR_MODELS[modelKey] || OPEN_SOURCE_OCR_MODELS.heb_best;
            const worker = await getOrCreateSeforimTesseractWorker(modelKey);
            await worker.setParameters({
                tessedit_pageseg_mode: pageSegMode || (cropRect ? '6' : '3'),
                preserve_interword_spaces: '1',
                user_defined_dpi: '300'
            });
            const result = searchable
                ? await worker.recognize(inputCanvas, { pdfTextOnly: true }, { pdf: true, text: true, blocks: true })
                : await worker.recognize(inputCanvas);
            const wordSpacedText = reconstructOcrTextWithWordSpacing(result.data);
            const text = cleanHebrewSeforimText(wordSpacedText);
            return { modelKey, meta, data: result.data, text, score: scoreOcrCandidate(modelKey, text, result.data.confidence) };
        }

        async function renderDocumentOcrPage(pdf, pageNumber) {
            const page = await pdf.getPage(pageNumber);
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(300 / 72, Math.sqrt(16000000 / Math.max(1, base.width * base.height)));
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.ceil(viewport.width));
            canvas.height = Math.max(1, Math.ceil(viewport.height));
            const ctx = canvas.getContext('2d', { alpha: false });
            try {
                await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
                return { canvas, viewport, page };
            } catch (error) {
                canvas.width = canvas.height = 0;
                throw error;
            }
        }

        let documentOcrBidi = null;
        async function embedDocumentOcrLayer(output, pageNumber, pdfBytes, viewport, region, lines) {
            if (!pdfBytes?.length) throw new Error('The OCR engine did not generate a searchable text layer.');
            const layerPdf = await PDFLib.PDFDocument.load(new Uint8Array(pdfBytes), { updateMetadata: false });
            const layerPage = layerPdf.getPage(0);
            // Reuse Tesseract's embedded Unicode glyphless font. Its native RTL
            // PDF emits negative text matrices that PDF.js can double-reverse.
            // Use one invisible visual-order text run per recognized line, placed
            // inside the measured line bounding box. No image or visible glyph
            // is added to the original PDF.
            if (!documentOcrBidi) {
                const { default: bidiFactory } = await import(new URL('./node_modules/bidi-js/dist/bidi.mjs', import.meta.url).href);
                documentOcrBidi = bidiFactory();
            }
            const fonts = layerPage.node.Resources().lookup(PDFLib.PDFName.of('Font'), PDFLib.PDFDict);
            const fontName = fonts.keys()[0]?.toString();
            if (!fontName) throw new Error('The OCR text layer has no embedded Unicode font.');
            const sx = layerPage.getWidth() / region.w;
            const sy = layerPage.getHeight() / region.h;
            const num = n => Number(n.toFixed(6));
            const operators = [];
            for (const line of lines || []) {
                const logical = cleanHebrewSeforimText(reconstructOcrTextWithWordSpacing({ lines: [line] }));
                const box = line.bbox;
                if (!logical || !box || box.x1 <= box.x0 || box.y1 <= box.y0) continue;
                const visual = documentOcrBidi.getReorderedString(logical, documentOcrBidi.getEmbeddingLevels(logical));
                const hex = visual.split('').map(char => char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
                // GlyphLessFont has a constant advance of 500 units per 1000.
                const size = Math.max(1, (box.y1 - box.y0) * sy);
                const squeeze = (box.x1 - box.x0) * sx / (size * 0.5 * visual.length) * 100;
                const x = box.x0 * sx;
                const y = layerPage.getHeight() - box.y1 * sy + size * 0.18;
                operators.push('BT 3 Tr ' + fontName + ' ' + num(size) + ' Tf ' + num(squeeze)
                    + ' Tz 1 0 0 1 ' + num(x) + ' ' + num(y) + ' Tm <' + hex + '> Tj ET');
            }
            if (!operators.length) throw new Error('OCR recognized text but did not provide usable line coordinates.');
            layerPage.node.set(PDFLib.PDFName.of('Contents'), layerPdf.context.register(layerPdf.context.flateStream(operators.join('\n'))));
            const layer = await output.embedPage(layerPage);
            // Tesseract's output represents a top-left-origin image. PDF-lib draws
            // from the bottom-left, transformed back into the actual PDF page
            // coordinate system (including rotation, CropBox offset and UserUnit).
            const [x, y] = viewport.convertToPdfPoint(region.x, region.y + region.h);
            const [rx, ry] = viewport.convertToPdfPoint(region.x + region.w, region.y + region.h);
            const [tx, ty] = viewport.convertToPdfPoint(region.x, region.y);
            output.getPage(pageNumber - 1).drawPage(layer, {
                x, y, width: Math.hypot(rx - x, ry - y),
                height: Math.hypot(tx - x, ty - y),
                rotate: PDFLib.degrees(Math.atan2(ry - y, rx - x) * 180 / Math.PI)
            });
        }

        function setPageOcrControlsBusy(busy) {
            for (const btn of document.querySelectorAll('.ocr-engine-btn')) btn.disabled = busy;
            for (const id of ['btnRerunOcr', 'btnOcrFullPage', 'btnDocumentOcr']) els[id].disabled = busy;
        }

        function updateDocumentOcrControls() {
            const job = documentOcrJob;
            const running = Boolean(job?.running);
            for (const id of ['documentOcrFirst', 'documentOcrLast', 'documentOcrModel', 'documentOcrSkipText', 'btnStartDocumentOcr']) {
                els[id].disabled = running || documentOcrSaving;
            }
            els.btnStopDocumentOcr.disabled = !running || job.cancelRequested;
            els.btnCloseDocumentOcr.disabled = running || documentOcrSaving;
            const ready = !running && !documentOcrSaving && Boolean(job?.results.length);
            els.btnSaveDocumentOcrText.disabled = !ready;
            els.btnSaveDocumentOcrPdf.disabled = !ready || !job?.output;
        }

        function openDocumentOcr() {
            if (!state.pdfDoc) return;
            if (pageOcrRunning) {
                showToast('Please wait for the current OCR scan to finish.');
                return;
            }
            if (documentOcrJob?.running || documentOcrSaving) return;
            documentOcrDialogPdf = state.pdfDoc;
            els.ocrModal.classList.add('hidden');
            els.documentOcrModal.classList.remove('hidden');
            if (documentOcrJob?.pdf !== state.pdfDoc) documentOcrJob = null;
            if (!documentOcrJob) {
                els.documentOcrFilename.textContent = state.seferTitle;
                els.documentOcrFirst.value = '1';
                els.documentOcrLast.value = String(state.totalPages);
                els.documentOcrFirst.max = els.documentOcrLast.max = String(state.totalPages);
                els.documentOcrModel.replaceChildren(new Option('Automatic model', 'otzaria_hybrid'));
                for (const [key, config] of Object.entries(OPEN_SOURCE_OCR_MODELS)) {
                    els.documentOcrModel.add(new Option(config.label, key));
                }
                if (tesseractWorkers.custom_local) els.documentOcrModel.add(new Option('Custom Hebrew model', 'custom_local'));
                els.documentOcrModel.value = selectedOcrEngine in OPEN_SOURCE_OCR_MODELS || selectedOcrEngine === 'otzaria_hybrid' || tesseractWorkers.custom_local
                    ? selectedOcrEngine : 'heb_best';
                els.documentOcrProgress.value = 0;
                els.documentOcrProgressLabel.textContent = 'Ready';
                els.documentOcrCount.textContent = '0 pages';
                els.documentOcrStatus.textContent = 'Large books may take a while. Stop after the current page to save completed results.';
            }
            updateDocumentOcrControls();
            els.btnStartDocumentOcr.focus();
        }

        async function startDocumentOcr() {
            if (!state.pdfDoc || pageOcrRunning || documentOcrJob?.running || documentOcrSaving) return;
            if (documentOcrDialogPdf !== state.pdfDoc) { openDocumentOcr(); return; }
            const first = Number(els.documentOcrFirst.value);
            const last = Number(els.documentOcrLast.value);
            if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > state.totalPages) {
                els.documentOcrStatus.textContent = 'Enter a valid range of PDF page numbers.';
                return;
            }
            const job = {
                pdf: state.pdfDoc, title: state.seferTitle, bytes: state.rawPdfBytes,
                first, last, requestedModel: els.documentOcrModel.value,
                profilePromise: state.pdfOcrProfilePromise, profile: state.pdfOcrProfile,
                skipText: els.documentOcrSkipText.checked, running: true, cancelRequested: false,
                results: [], output: null, failed: 0, blank: 0, reused: 0, current: first
            };
            documentOcrJob = job;
            updateDocumentOcrControls();
            const total = last - first + 1;
            els.documentOcrProgress.max = total;
            els.documentOcrProgress.value = 0;
            els.documentOcrCount.textContent = '0 / ' + total + ' pages';
            els.documentOcrProgressLabel.textContent = 'Preparing original PDF…';
            els.documentOcrStatus.textContent = 'Preparing searchable copy. The original file will not change.';
            try {
                job.output = await PDFLib.PDFDocument.load(job.bytes.slice(), { updateMetadata: false });
                if (job.output.getPageCount() !== job.pdf.numPages) throw new Error('PDF page count mismatch.');
                const hybrid = job.requestedModel === 'otzaria_hybrid';
                const profile = hybrid ? (await job.profilePromise || job.profile) : null;
                const modelKey = hybrid ? (profile?.modelKey || 'heb_best') : job.requestedModel;
                for (let pageNumber = first; pageNumber <= last && !job.cancelRequested; pageNumber++) {
                    job.current = pageNumber;
                    els.documentOcrProgressLabel.textContent = 'Page ' + pageNumber + ' of ' + last;
                    let rendered = null;
                    let processed = null;
                    let pageText = '';
                    try {
                        const sourcePage = await job.pdf.getPage(pageNumber);
                        if (job.skipText) {
                            const existing = await sourcePage.getTextContent();
                            const text = cleanHebrewSeforimText(existing.items.map(item => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join(''));
                            if (isUsableEmbeddedPdfText(text)) {
                                job.reused++;
                                job.results.push({ pageNumber, text, status: 'existing' });
                                continue;
                            }
                        }
                        rendered = await renderDocumentOcrPage(job.pdf, pageNumber);
                        const original = rendered.canvas;
                        processed = prepareOcrInput(original, modelKey, hybrid);
                        const regions = orderedOcrRegions(original, processed, modelKey) || [{ x: 0, y: 0, w: original.width, h: original.height, label: 'whole page' }];
                        const parts = [];
                        for (const region of regions) {
                            if (!job.cancelRequested) els.documentOcrStatus.textContent = 'Recognizing ' + region.label + ' — ' + (OPEN_SOURCE_OCR_MODELS[modelKey]?.label || modelKey);
                            const input = regions.length === 1 ? processed : cropOcrCanvas(processed, region);
                            try {
                                const result = await recognizeSeforimRaster(modelKey, input, regions.length > 1 ? '6' : '3', null, true);
                                parts.push({ region: { ...region, w: input.width, h: input.height }, text: result.text, pdf: result.data.pdf, lines: result.data.lines });
                            } finally {
                                if (input !== processed) input.width = input.height = 0;
                            }
                        }
                        pageText = parts.map(part => part.text).filter(Boolean).join('\n\n');
                        // Finish recognition for every region before adding any layer.
                        for (const part of parts) {
                            if (part.text) await embedDocumentOcrLayer(job.output, pageNumber, part.pdf, rendered.viewport, part.region, part.lines);
                        }
                        if (!pageText) job.blank++;
                        job.results.push({ pageNumber, text: pageText, status: pageText ? 'ocr' : 'blank' });
                    } catch (error) {
                        console.warn('Document OCR failed for PDF page ' + pageNumber, error);
                        job.failed++;
                        job.results.push({ pageNumber, text: pageText, status: 'failed' });
                    } finally {
                        if (processed) processed.width = processed.height = 0;
                        if (rendered?.canvas && rendered.canvas !== processed) rendered.canvas.width = rendered.canvas.height = 0;
                        els.documentOcrProgress.value = job.results.length;
                        els.documentOcrCount.textContent = job.results.length + ' / ' + total + ' pages';
                        // Yield between pages so Stop and the window remain responsive.
                        await new Promise(resolve => setTimeout(resolve, 0));
                    }
                }
                const cancelled = job.cancelRequested && job.results.length < total;
                els.documentOcrProgressLabel.textContent = cancelled ? 'Stopped' : job.failed ? 'Completed with errors' : 'Completed';
                els.documentOcrStatus.textContent = job.results.length + ' processed; ' + job.reused + ' reused existing text; ' + job.blank
                    + ' had no recognized text; ' + job.failed + ' failed.' + (cancelled ? ' Unprocessed pages remain unchanged.' : '')
                    + ' Review recognition before relying on the text.';
            } catch (error) {
                console.error('Could not prepare document OCR', error);
                els.documentOcrProgressLabel.textContent = 'Could not complete OCR';
                els.documentOcrStatus.textContent = error.message || String(error);
            } finally {
                job.running = false;
                updateDocumentOcrControls();
            }
        }

        function requestStopDocumentOcr() {
            if (!documentOcrJob?.running) return;
            documentOcrJob.cancelRequested = true;
            els.documentOcrStatus.textContent = 'Stopping after the current page…';
            updateDocumentOcrControls();
        }

        async function saveDocumentOcr(format) {
            const job = documentOcrJob;
            if (!job?.results.length || job.running || documentOcrSaving) return;
            documentOcrSaving = true;
            updateDocumentOcrControls();
            try {
                const incomplete = job.results.length < job.last - job.first + 1 || job.failed > 0;
                const range = job.first === 1 && job.last === job.pdf.numPages ? '' : '_pages_' + job.first + '-' + job.last;
                const stem = job.title + range + (incomplete ? '_partial' : '');
                const content = format === 'pdf'
                    ? await job.output.save()
                    : '\uFEFF' + job.results.map(({ pageNumber, status, text }) =>
                        '--- PDF page ' + pageNumber + ' ---\n' + (status === 'failed' ? '[OCR failed for this page]\n' : status === 'blank' ? '[No text recognized]\n' : '') + text
                    ).join('\n\n');
                const result = await downloadFile(stem + (format === 'pdf' ? '_searchable.pdf' : '_OCR.txt'), content,
                    format === 'pdf' ? 'application/pdf' : 'text/plain;charset=utf-8');
                if (!result?.canceled) showToast('Saved ' + result.filename);
            } catch (error) {
                console.error('Document OCR export failed', error);
                showToast('Could not save the ' + (format === 'pdf' ? 'searchable PDF' : 'text export') + '.');
            } finally {
                documentOcrSaving = false;
                updateDocumentOcrControls();
            }
        }

        async function runHebrewOcrOnCanvasRegion(sourcePdfCanvas, cropRect = null, pageNumber = null, logicalCanvas = null) {
            if (pageOcrRunning || documentOcrJob?.running) {
                showToast('Wait for the current OCR scan to finish.');
                return '';
            }
            pageOcrRunning = true;
            const requestedModel = selectedOcrEngine;
            setPageOcrControlsBusy(true);
            lastOcrSourceCanvas = sourcePdfCanvas;
            lastOcrLogicalCanvas = logicalCanvas || lastOcrLogicalCanvas || document.getElementById('ocrCanvasA');
            lastOcrSelectionRect = cropRect;
            lastOcrPageNumber = pageNumber || state.currentPage;

            const ocrModal = document.getElementById('ocrModal');
            const ocrTextarea = document.getElementById('ocrResultTextarea');
            const progressWrap = document.getElementById('ocrProgressWrap');
            const progressBar = document.getElementById('ocrProgressBar');
            const statusSub = document.getElementById('ocrStatusSub');
            const previewBox = document.getElementById('ocrCropPreviewBox');
            const previewImg = document.getElementById('ocrCropPreviewImg');

            ocrModal.classList.remove('hidden');
            progressWrap.classList.remove('hidden');
            progressBar.style.width = '18%';
            ocrTextarea.value = '';
            ocrTextarea.dir = requestedModel === 'eng_best' ? 'ltr' : requestedModel === 'heb_eng' ? 'auto' : 'rtl';
            ocrTextarea.placeholder = 'Recognizing text (300 DPI)…';

            try {
                const hiDpiRawCanvas = await renderHighDpiPdfCrop(lastOcrPageNumber, cropRect, sourcePdfCanvas, lastOcrLogicalCanvas);
                if (previewBox && previewImg) {
                    previewImg.src = hiDpiRawCanvas.toDataURL('image/png');
                    previewBox.classList.remove('hidden');
                    els.ocrPreviewTitle.textContent = 'Original scan';
                }

                if (requestedModel === 'otzaria_hybrid') {
                    statusSub.textContent = 'Checking embedded PDF text layer...';
                    const normW = (lastOcrLogicalCanvas && lastOcrLogicalCanvas.width) ? lastOcrLogicalCanvas.width : sourcePdfCanvas.width;
                    const normH = (lastOcrLogicalCanvas && lastOcrLogicalCanvas.height) ? lastOcrLogicalCanvas.height : sourcePdfCanvas.height;
                    const embeddedText = await extractEmbeddedPdfTextInRegion(
                        lastOcrPageNumber,
                        cropRect,
                        normW,
                        normH
                    );
                    const embeddedTextIsValid = cropRect
                        ? isValidHebrewTextLayer(embeddedText)
                        : (isValidHebrewTextLayer(embeddedText) && isUsableEmbeddedPdfText(embeddedText));
                    if (embeddedTextIsValid) {
                        progressBar.style.width = '100%';
                        statusSub.textContent = 'Extracted directly from PDF text layer (100% Exact)';
                        ocrTextarea.value = embeddedText;
                        setTimeout(() => progressWrap.classList.add('hidden'), 350);
                        return embeddedText;
                    }

                    if (!window.desktopAPI) {
                        statusSub.textContent = 'Checking Windows.Media.Ocr native engine...';
                        const winNativeText = await tryWindowsNativeMediaOcr(hiDpiRawCanvas);
                        if (winNativeText && winNativeText.length >= 2) {
                            const cleanedWin = cleanHebrewSeforimText(winNativeText);
                            progressBar.style.width = '100%';
                            statusSub.textContent = 'Recognized via Native Windows.Media.Ocr (Offline)';
                            ocrTextarea.value = cleanedWin;
                            setTimeout(() => progressWrap.classList.add('hidden'), 350);
                            return cleanedWin;
                        }
                    }
                }

                const isHybrid = requestedModel === 'otzaria_hybrid';
                let detectedTypography = state.pdfOcrProfile;
                if (isHybrid && state.pdfOcrProfilePromise) {
                    statusSub.textContent = 'Checking embedded PDF font and document metadata...';
                    detectedTypography = await state.pdfOcrProfilePromise;
                    state.pdfOcrProfile = detectedTypography;
                }
                const primaryModel = isHybrid
                    ? (detectedTypography?.modelKey || 'heb_best')
                    : requestedModel;
                const runModel = async (modelKey, inputCanvas, pageSegMode) => {
                    const meta = OPEN_SOURCE_OCR_MODELS[modelKey] || OPEN_SOURCE_OCR_MODELS.heb_best;
                    statusSub.textContent = 'Running ' + meta.label + ' — high-resolution scan...';
                    return recognizeSeforimRaster(modelKey, inputCanvas, pageSegMode, cropRect);
                };

                const runPageModel = async (modelKey, inputCanvas) => {
                    const regions = cropRect ? null : orderedOcrRegions(hiDpiRawCanvas, inputCanvas, modelKey);
                    if (!regions) return runModel(modelKey, inputCanvas, cropRect ? '6' : '3');
                    const parts = [];
                    for (let i = 0; i < regions.length; i++) {
                        const part = await runModel(modelKey, cropOcrCanvas(inputCanvas, regions[i]), '6');
                        parts.push(part);
                        progressBar.style.width = Math.round(((i + 1) / regions.length) * 75) + '%';
                        statusSub.textContent = 'Reading ' + regions[i].label + ' (' + (i + 1) + '/' + regions.length + ')...';
                    }
                    const text = parts.map(part => part.text).filter(Boolean).join('\n\n');
                    const totalChars = parts.reduce((sum, part) => sum + part.text.length, 0);
                    const confidence = totalChars
                        ? parts.reduce((sum, part) => sum + (Number(part.data.confidence) || 0) * part.text.length, 0) / totalChars
                        : 0;
                    return {
                        modelKey,
                        meta: parts[0]?.meta || OPEN_SOURCE_OCR_MODELS[modelKey] || OPEN_SOURCE_OCR_MODELS.heb_best,
                        data: { confidence },
                        text,
                        score: scoreOcrCandidate(modelKey, text, confidence),
                        splitColumns: true
                    };
                };

                const primaryInput = prepareOcrInput(hiDpiRawCanvas, primaryModel, isHybrid);
                if (isHybrid && detectedTypography?.reason) statusSub.textContent = 'Using ' + (OPEN_SOURCE_OCR_MODELS[primaryModel]?.label || primaryModel) + ' — ' + detectedTypography.reason;
                let best = await runPageModel(primaryModel, primaryInput);

                // A book's profile selects one OCR model. Keep it for every page; low confidence is reported, never used to switch engines.

                progressBar.style.width = '100%';
                const conf = Number.isFinite(best.data.confidence) ? ` (${Math.round(best.data.confidence)}% engine confidence)` : '';
                const qualityNote = best.score < 62
                    ? ' — low-confidence scan; try a tighter crop or another model'
                    : best.score < 78 ? ' — review the result carefully' : '';
                statusSub.textContent = `Completed — ${best.meta.label}${best.splitColumns ? (primaryModel === 'eng_best' ? ' (two columns, left then right)' : ' (two columns, right then left)') : ''}${conf}${qualityNote}`;
                ocrTextarea.value = best.text || 'לא זוהה טקסט באזור שנבחר. נסה לסמן אזור רחב יותר או להחליף מנוע.';
                setTimeout(() => progressWrap.classList.add('hidden'), 500);
                return best.text;
            } catch (err) {
                console.error('OCR Error:', err);
                statusSub.textContent = window.desktopAPI ? 'Offline OCR failed — check the bundled model files' : 'OCR failed — check connection or load local .traineddata';
                ocrTextarea.value = window.desktopAPI ? 'שגיאה בטעינת מנוע OCR הכלול באפליקציה. נסה לבחור מנוע OCR אחר.' : 'שגיאה בטעינת מנוע ה-OCR. בדוק את החיבור או טען קובץ .traineddata מקומי.';
                progressWrap.classList.add('hidden');
                return '';
            } finally {
                pageOcrRunning = false;
                setPageOcrControlsBusy(false);
            }
        }

        let activeOcrSelection = null;
        let ocrSelectionGlobalListenersAttached = false;

        function attachOcrSelectionEvents(ocrCanvas, pdfCanvas) {
            const getCanvasPt = (e, canvas) => {
                const rect = canvas.getBoundingClientRect();
                const clientX = e.clientX;
                const clientY = e.clientY;
                return {
                    x: Math.max(0, Math.min(canvas.width, ((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width)),
                    y: Math.max(0, Math.min(canvas.height, ((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height))
                };
            };

            const drawSelectionBox = (selection, rect) => {
                const ctx = selection.ocrCanvas.getContext('2d');
                ctx.clearRect(0, 0, selection.ocrCanvas.width, selection.ocrCanvas.height);
                if (!rect) return;
                ctx.save();
                ctx.fillStyle = 'rgba(180, 83, 9, 0.12)';
                ctx.strokeStyle = '#b45309';
                ctx.lineWidth = 2;
                ctx.setLineDash([5, 3]);
                ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
                ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
                ctx.restore();
            };

            ocrCanvas.addEventListener('mousedown', (e) => {
                if (state.activeTool !== 'ocr') return;
                e.preventDefault();
                activeOcrSelection = {
                    ocrCanvas,
                    pdfCanvas,
                    startPt: getCanvasPt(e, ocrCanvas),
                    currentRect: null
                };
            });

            // One global mouse listener pair serves every page. Do not attach a window
            // listener per virtualized PDF page or scrolling through a long sefer leaks listeners.
            if (!ocrSelectionGlobalListenersAttached) {
                window.addEventListener('mousemove', (e) => {
                    const selection = activeOcrSelection;
                    if (!selection || !selection.startPt) return;
                    const pt = getCanvasPt(e, selection.ocrCanvas);
                    selection.currentRect = {
                        x: Math.min(selection.startPt.x, pt.x),
                        y: Math.min(selection.startPt.y, pt.y),
                        w: Math.abs(pt.x - selection.startPt.x),
                        h: Math.abs(pt.y - selection.startPt.y)
                    };
                    drawSelectionBox(selection, selection.currentRect);
                });

                window.addEventListener('mouseup', async () => {
                    const selection = activeOcrSelection;
                    if (!selection) return;
                    activeOcrSelection = null;
                    const ocrCanvas = selection.ocrCanvas;
                    const ctx = ocrCanvas.getContext('2d');
                    ctx.clearRect(0, 0, ocrCanvas.width, ocrCanvas.height);

                    const slotPage = parseInt(ocrCanvas.dataset.pageNumber || state.currentPage, 10);
                    const pageView = !selection.pdfCanvas && continuousPdfViewer
                        ? continuousPdfViewer.getPageView(slotPage - 1)
                        : null;
                    const sourceCanvas = selection.pdfCanvas || (pageView && pageView.div && pageView.div.querySelector('canvas'));
                    if (!sourceCanvas) return;

                    if (selection.currentRect && selection.currentRect.w > 12 && selection.currentRect.h > 12) {
                        await runHebrewOcrOnCanvasRegion(sourceCanvas, selection.currentRect, slotPage, ocrCanvas);
                    }
                    // A click without a dragged rectangle is not a request to OCR
                    // the whole page. Full-page OCR has its own explicit button.
                });
                ocrSelectionGlobalListenersAttached = true;
            }
        }

        // =========================================================================
        // 10. ZOOM, PINCH-TO-ZOOM & DRAG-TO-PAN ENGINE
        // =========================================================================
        let pinchSettleTimer = null;
        let pendingZoom = null;
        let zoomRequest = 0;

        async function fitZoom(axis, immediateRender = true) {
            if (!state.pdfDoc) return;
            const request = ++zoomRequest;
            const pdfDocument = state.pdfDoc;
            const pageNumber = state.currentPage;
            const readingMode = state.readingMode;
            const spreadMode = state.spreadMode;
            const hasSecondPage = readingMode === 'pages' && spreadMode === 2 && pageNumber < state.totalPages;

            try {
                const scale = pageScale(hasSecondPage);
                const pages = await Promise.all([pdfDocument.getPage(pageNumber),
                    hasSecondPage ? pdfDocument.getPage(pageNumber + 1) : null]);
                if (request !== zoomRequest || pdfDocument !== state.pdfDoc || pageNumber !== state.currentPage
                    || readingMode !== state.readingMode || spreadMode !== state.spreadMode) return;

                const first = pages[0].getViewport({ scale });
                const second = pages[1]?.getViewport({ scale });
                const container = readingMode === 'scroll' && immediateRender
                    ? els.continuousScrollContainer : els.bookViewport;
                const style = getComputedStyle(container);
                const available = axis === 'width'
                    ? container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
                    : container.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
                const size = axis === 'width'
                    ? first.width + (second?.width ?? 0) : Math.max(first.height, second?.height ?? 0);
                if (available <= 0) return;

                resetPanOffset();
                setZoom(Math.floor(available / size * 100) / 100, immediateRender);
            } catch (error) {
                if (pdfDocument === state.pdfDoc) console.warn('Could not fit PDF page', error);
            }
        }

        function updateZoomControls(value = state.zoom) {
            const percent = Math.round(value * 100);
            if (els.zoomPercentLabel) els.zoomPercentLabel.textContent = `${percent}%`;
            if (els.zoomSlider) els.zoomSlider.value = String(Math.min(600, Math.max(50, percent)));
        }

        function updateSpreadTransform() {
            els.seferSpreadContainer.style.transform = `translate3d(${state.panX}px, ${state.panY}px, 0)`;
        }

        function resetPanOffset() {
            state.panX = 0;
            state.panY = 0;
            updateSpreadTransform();
        }

        function setZoom(newZoom, immediateRender = true) {
            ++zoomRequest;
            clearTimeout(pinchSettleTimer);
            pinchSettleTimer = null;
            pendingZoom = null;
            const clamped = Math.min(6, Math.max(0.5, Math.round(newZoom * 100) / 100));
            const changed = clamped !== state.zoom;
            state.zoom = clamped;
            updateZoomControls();
            if (!changed || !immediateRender) return;

            resetPanOffset();
            renderSpread();
            if (state.splitViewActive && state.readingMode !== 'scroll') {
                renderCompanionSplitPage();
            }
        }

        function schedulePinchSettleRender(targetZoom) {
            const request = ++zoomRequest;
            const pdfDocument = state.pdfDoc;
            pendingZoom = targetZoom;
            updateZoomControls(targetZoom);
            clearTimeout(pinchSettleTimer);
            pinchSettleTimer = setTimeout(() => {
                if (request === zoomRequest && pdfDocument === state.pdfDoc) setZoom(targetZoom);
            }, 140);
        }

        function initPinchAndPanGestures() {
            const handleWheelPinch = (e) => {
                if (!state.pdfDoc) return;
                if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    const zoomFactor = Math.exp(-e.deltaY * 0.008);
                    const target = (pendingZoom ?? state.zoom) * zoomFactor;
                    schedulePinchSettleRender(Math.min(6, Math.max(0.5, target)));
                }
            };

            window.addEventListener('wheel', handleWheelPinch, { passive: false, capture: true });

            // Page mode uses native scroll positions. A gesture that starts
            // inside a page cannot turn it on momentum alone: stop and scroll
            // again at the edge. Fit-page mode still advances with a normal notch.
            const viewport = els.bookViewport;
            let edgeDelta = 0;
            let lastWheelAt = -Infinity;
            let gestureDirection = 0;
            let gestureBlocked = false;
            let lastTurn = -Infinity;
            let wheelContext = null;
            let draggingScrollbar = false;
            const pageTurnConfig = () => state.pageTurnSensitivity === 'careful'
                ? { pause: 240, cooldown: 320, zoomed: 144, fitted: 100 }
                : { pause: 150, cooldown: 200, zoomed: 80, fitted: 64 };

            function blockEdgeGesture() {
                edgeDelta = 0;
                gestureBlocked = true;
                lastWheelAt = performance.now();
            }

            function overScrollbar(event) {
                const rect = viewport.getBoundingClientRect();
                if (event.clientX < rect.left || event.clientX >= rect.right ||
                    event.clientY < rect.top || event.clientY >= rect.bottom) return false;
                const x = event.clientX - rect.left, y = event.clientY - rect.top;
                return x < viewport.clientLeft || x >= viewport.clientLeft + viewport.clientWidth ||
                    y < viewport.clientTop || y >= viewport.clientTop + viewport.clientHeight;
            }

            viewport.addEventListener('pointerdown', event => {
                if (state.readingMode === 'pages' && overScrollbar(event)) {
                    draggingScrollbar = true;
                    blockEdgeGesture();
                }
            }, true);
            function releaseScrollbar() {
                if (draggingScrollbar) blockEdgeGesture();
                draggingScrollbar = false;
            }
            window.addEventListener('pointerup', releaseScrollbar, true);
            window.addEventListener('pointercancel', releaseScrollbar, true);
            window.addEventListener('blur', releaseScrollbar);

            viewport.addEventListener('wheel', (e) => {
                if (!state.pdfDoc || state.readingMode !== 'pages' || e.defaultPrevented
                    || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !e.deltaY
                    || Math.abs(e.deltaX) > Math.abs(e.deltaY)
                    || e.target.closest('button, input, select, textarea, [contenteditable]')) return;
                const now = performance.now();
                const config = pageTurnConfig();
                const context = [state.pdfDoc, state.currentPage, state.zoom, state.spreadMode, state.pageTurnSensitivity];
                if (!wheelContext || context.some((value, i) => value !== wheelContext[i])) {
                    // Preserve the momentum lock across an automatic page turn.
                    if (!wheelContext || wheelContext[0] !== state.pdfDoc) {
                        lastWheelAt = lastTurn = -Infinity;
                    }
                    edgeDelta = 0;
                    gestureDirection = 0;
                    gestureBlocked = now - lastWheelAt <= config.pause;
                    wheelContext = context;
                }
                if (draggingScrollbar || e.buttons || state.isPanning || state.isPinching || overScrollbar(e)) {
                    blockEdgeGesture();
                    return; // native scrollbar/hand drag, never a page-turn command
                }
                const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.clientHeight : 1);
                const direction = Math.sign(delta);
                const gap = now - lastWheelAt;
                if (gap > config.pause) {
                    edgeDelta = 0;
                    gestureBlocked = false;
                } else if (direction !== gestureDirection) {
                    edgeDelta = 0;
                    // Direction changes inside the same gesture do not unlock momentum.
                }
                gestureDirection = direction;
                lastWheelAt = now;
                if (state.isRendering) {
                    e.preventDefault();
                    blockEdgeGesture();
                    return;
                }
                const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
                const atEdge = direction > 0 ? viewport.scrollTop >= maxScroll - 2 : viewport.scrollTop <= 2;
                if (!atEdge) {
                    blockEdgeGesture();
                    return; // Chromium scrolls the current page at its normal precision
                }
                e.preventDefault();
                if (gestureBlocked || now - lastTurn < config.cooldown) {
                    gestureBlocked = true;
                    return;
                }
                // The responsive setting accepts a normal wheel notch after
                // a brief pause; careful mode retains the stronger threshold.
                edgeDelta += Math.min(120, Math.abs(delta));
                if (edgeDelta < (maxScroll > 4 ? config.zoomed : config.fitted)) return;
                const step = state.spreadMode === 2 ? 2 : 1;
                const target = state.currentPage + direction * step;
                blockEdgeGesture();
                if ((direction > 0 && target > state.totalPages) || (direction < 0 && state.currentPage === 1)) return;
                lastTurn = now;
                goToPage(target, false, direction > 0 ? 'top' : 'bottom');
            }, { passive: false });

            let initialPinchDist = null;
            let startTouchZoom = 1;

            const getTouchDist = (touches) => {
                const dx = touches[0].clientX - touches[1].clientX;
                const dy = touches[0].clientY - touches[1].clientY;
                return Math.hypot(dx, dy);
            };

            const handleTouchStart = (e) => {
                if (!state.pdfDoc) return;
                if (e.touches.length === 2) {
                    e.preventDefault();
                    state.isPinching = true;
                    initialPinchDist = getTouchDist(e.touches);
                    startTouchZoom = state.zoom;
                }
            };

            const handleTouchMove = (e) => {
                if (e.touches.length === 2) {
                    e.preventDefault();
                    if (!state.isPinching || !initialPinchDist) {
                        state.isPinching = true;
                        initialPinchDist = getTouchDist(e.touches);
                        startTouchZoom = state.zoom;
                        return;
                    }
                    const dist = getTouchDist(e.touches);
                    const scaleFactor = dist / initialPinchDist;
                    const targetZoom = Math.min(6, Math.max(0.5, startTouchZoom * scaleFactor));
                    schedulePinchSettleRender(targetZoom);
                }
            };

            document.addEventListener('touchstart', handleTouchStart, { passive: false, capture: true });
            document.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });

            window.addEventListener('touchend', (e) => {
                if (state.isPinching && e.touches.length < 2) {
                    state.isPinching = false;
                    initialPinchDist = null;
                }
            });

            let panStartX = 0, panStartY = 0;
            let panScrollLeft = 0, panScrollTop = 0;

            viewport.addEventListener('mousedown', (e) => {
                if (!state.pdfDoc || state.readingMode === 'scroll' || state.activeTool !== 'read' || e.button !== 0
                    || overScrollbar(e) || e.target.closest('.haarah-pin, button, input, select, textarea, [contenteditable]')) return;
                if (viewport.scrollHeight <= viewport.clientHeight && viewport.scrollWidth <= viewport.clientWidth) return;
                state.isPanning = true;
                panStartX = e.clientX;
                panStartY = e.clientY;
                panScrollLeft = viewport.scrollLeft;
                panScrollTop = viewport.scrollTop;
                blockEdgeGesture();
                viewport.style.cursor = 'grabbing';
            });

            function endPan() {
                if (!state.isPanning) return;
                state.isPanning = false;
                blockEdgeGesture();
                viewport.style.cursor = state.readingMode === 'pages' && state.activeTool === 'read' ? 'grab' : 'default';
            }
            window.addEventListener('mousemove', (e) => {
                if (!state.isPanning) return;
                if (!(e.buttons & 1) || state.readingMode === 'scroll' || state.activeTool !== 'read') { endPan(); return; }
                viewport.scrollLeft = panScrollLeft - (e.clientX - panStartX);
                viewport.scrollTop = panScrollTop - (e.clientY - panStartY);
            });
            window.addEventListener('mouseup', endPan);
            window.addEventListener('blur', endPan);

            // Optical Rashi Magnifier Loupe (Hold Alt while hovering over a Daf)
            const loupeCanvas = document.getElementById('opticalLoupe');
            const loupeCtx = loupeCanvas ? loupeCanvas.getContext('2d') : null;

            window.addEventListener('mousemove', (e) => {
                if (!loupeCanvas || !loupeCtx || !state.pdfDoc || !e.altKey) {
                    if (loupeCanvas && !loupeCanvas.classList.contains('hidden')) {
                        loupeCanvas.classList.add('hidden');
                    }
                    return;
                }

                const splitCanvas = document.getElementById('splitPdfCanvas');
                const targetCanvas = [els.pdfCanvasA, els.pdfCanvasB, splitCanvas].find(c => {
                    if (!c || c.offsetParent === null) return false;
                    const r = c.getBoundingClientRect();
                    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
                });

                if (!targetCanvas) {
                    loupeCanvas.classList.add('hidden');
                    return;
                }

                const rect = targetCanvas.getBoundingClientRect();
                const normX = (e.clientX - rect.left) / rect.width;
                const normY = (e.clientY - rect.top) / rect.height;

                const srcX = normX * targetCanvas.width;
                const srcY = normY * targetCanvas.height;
                const zoomMag = 2.2;
                const radius = loupeCanvas.width / 2;
                const sampleW = loupeCanvas.width / zoomMag;
                const sampleH = loupeCanvas.height / zoomMag;

                loupeCanvas.style.left = `${e.clientX - radius}px`;
                loupeCanvas.style.top = `${e.clientY - radius - 16}px`;
                loupeCanvas.classList.remove('hidden');

                loupeCtx.save();
                loupeCtx.fillStyle = '#fffdf9';
                loupeCtx.fillRect(0, 0, loupeCanvas.width, loupeCanvas.height);
                loupeCtx.drawImage(
                    targetCanvas,
                    srcX - sampleW / 2,
                    srcY - sampleH / 2,
                    sampleW,
                    sampleH,
                    0,
                    0,
                    loupeCanvas.width,
                    loupeCanvas.height
                );
                loupeCtx.restore();
            });

            window.addEventListener('keyup', (e) => {
                if (e.key === 'Alt' && loupeCanvas) {
                    loupeCanvas.classList.add('hidden');
                }
            });
        }

        // =========================================================================
        // 11. STANDALONE EXPORT & 2026 FRAMELESS WPF WINDOWS .EXE INSTALLER
        // =========================================================================
        let printRangeMode = 'current'; // 'current' | 'spread' | 'custom'
        let printIncludeHighlights = true;
        let printIncludeNotes = true;

        function wrapCanvasTextLines(ctx, text, maxWidth) {
            const paragraphs = String(text || '').split('\n');
            const lines = [];
            for (const para of paragraphs) {
                const words = para.trim().split(/\s+/);
                if (words.length === 0 || (words.length === 1 && !words[0])) {
                    lines.push('');
                    continue;
                }
                let currentLine = words[0];
                for (let i = 1; i < words.length; i++) {
                    const testLine = currentLine + ' ' + words[i];
                    if (ctx.measureText(testLine).width <= maxWidth) {
                        currentLine = testLine;
                    } else {
                        lines.push(currentLine);
                        currentLine = words[i];
                    }
                }
                lines.push(currentLine);
            }
            return lines;
        }

        async function renderAnnotatedPageCanvas(pageNum, opts = {}) {
            const includeHighlights = opts.includeHighlights !== undefined ? opts.includeHighlights : true;
            const includeNotes = opts.includeNotes !== undefined ? opts.includeNotes : true;
            const renderScale = opts.scale || 3.0;

            const page = await state.pdfDoc.getPage(pageNum);
            const viewport = page.getViewport({ scale: renderScale });
            const pageW = Math.floor(viewport.width);
            const pageH = Math.floor(viewport.height);

            // 1. Render base PDF page onto offscreen canvas
            const dafCanvas = document.createElement('canvas');
            dafCanvas.width = pageW;
            dafCanvas.height = pageH;
            const dafCtx = dafCanvas.getContext('2d');
            dafCtx.fillStyle = '#fffdf9';
            dafCtx.fillRect(0, 0, pageW, pageH);

            await page.render({ canvasContext: dafCtx, viewport }).promise;

            // 2. Overlay freehand highlights if enabled
            if (includeHighlights) {
                const strokes = state.highlights[pageNum] || [];
                strokes.forEach(stroke => {
                    if (!stroke.points || stroke.points.length === 0) return;
                    dafCtx.save();
                    dafCtx.strokeStyle = stroke.color;
                    dafCtx.lineWidth = Math.max(16, pageH * (stroke.size || 0.022));
                    dafCtx.lineCap = 'round';
                    dafCtx.lineJoin = 'round';
                    dafCtx.beginPath();
                    stroke.points.forEach((pt, idx) => {
                        const px = pt.x * pageW;
                        const py = pt.y * pageH;
                        if (idx === 0) dafCtx.moveTo(px, py);
                        else dafCtx.lineTo(px, py);
                    });
                    if (stroke.points.length === 1) {
                        dafCtx.lineTo(stroke.points[0].x * pageW + 0.5, stroke.points[0].y * pageH);
                    }
                    dafCtx.stroke();
                    dafCtx.restore();
                });
            }

            // 3. Overlay margin pins & optional Gilyon Ha'aros footer
            const pageNotes = state.haaros.filter(h => h.page === pageNum);
            const pinnedNotes = pageNotes.filter(h => h.x !== null && h.y !== null);

            if (includeNotes && pinnedNotes.length > 0) {
                pinnedNotes.forEach((note, idx) => {
                    const label = numberToHebrewGematria(idx + 1);
                    const cx = note.x * pageW;
                    const cy = note.y * pageH;
                    const boxSize = Math.max(28, Math.round(pageW * 0.024));

                    dafCtx.save();
                    dafCtx.fillStyle = '#fffbeb';
                    dafCtx.strokeStyle = '#d97706';
                    dafCtx.lineWidth = 2;
                    dafCtx.beginPath();
                    dafCtx.roundRect(cx - boxSize / 2, cy - boxSize / 2, boxSize, boxSize, 6);
                    dafCtx.fill();
                    dafCtx.stroke();

                    dafCtx.fillStyle = '#92400e';
                    dafCtx.font = `700 ${Math.round(boxSize * 0.6)}px "Frank Ruhl Libre", serif`;
                    dafCtx.textAlign = 'center';
                    dafCtx.textBaseline = 'middle';
                    dafCtx.fillText(label, cx, cy + 1);
                    dafCtx.restore();
                });
            }

            if (!includeNotes || pageNotes.length === 0) {
                return dafCanvas;
            }

            // Prepare Gilyon Ha'aros formatted block below the Daf
            const padX = Math.round(pageW * 0.06);
            const contentW = pageW - padX * 2;
            const fontSize = Math.max(18, Math.round(pageW * 0.0155));
            const lineHeight = Math.round(fontSize * 1.45);
            const headerHeight = Math.round(fontSize * 2.6);

            const measureCtx = dafCanvas.getContext('2d');
            measureCtx.font = `${fontSize}px "Frank Ruhl Libre", serif`;

            const formattedNotes = [];
            let pinnedCounter = 0;

            pageNotes.forEach(note => {
                let prefix = '• ';
                if (note.x !== null && note.y !== null) {
                    pinnedCounter++;
                    prefix = `[${numberToHebrewGematria(pinnedCounter)}] `;
                }
                const lines = wrapCanvasTextLines(measureCtx, prefix + note.text, contentW);
                formattedNotes.push(lines);
            });

            const totalLinesCount = formattedNotes.reduce((acc, lines) => acc + lines.length, 0);
            const noteGap = Math.round(fontSize * 0.65);
            const footerH = headerHeight + (totalLinesCount * lineHeight) + (formattedNotes.length * noteGap) + Math.round(pageH * 0.04);

            const outCanvas = document.createElement('canvas');
            outCanvas.width = pageW;
            outCanvas.height = pageH + footerH;
            const outCtx = outCanvas.getContext('2d');

            outCtx.fillStyle = '#fffdf9';
            outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
            outCtx.drawImage(dafCanvas, 0, 0);

            // Divider rule
            const topY = pageH + Math.round(fontSize * 0.5);
            outCtx.strokeStyle = '#d6d3cd';
            outCtx.lineWidth = 2;
            outCtx.beginPath();
            outCtx.moveTo(padX, topY);
            outCtx.lineTo(pageW - padX, topY);
            outCtx.stroke();

            // Section Title
            outCtx.direction = 'rtl';
            outCtx.textAlign = 'right';
            outCtx.fillStyle = '#78350f';
            outCtx.font = `700 ${Math.round(fontSize * 1.08)}px "Frank Ruhl Libre", serif`;
            const dafStr = pageToDafLabel(pageNum);
            outCtx.fillText(`גיליון הערות וחידושים — ${state.seferTitle} (${dafStr})`, pageW - padX, topY + Math.round(fontSize * 1.55));

            // Render each note
            let cursorY = topY + headerHeight + Math.round(fontSize * 0.5);
            outCtx.fillStyle = '#1c1917';
            outCtx.font = `${fontSize}px "Frank Ruhl Libre", serif`;

            formattedNotes.forEach(lines => {
                lines.forEach(line => {
                    outCtx.fillText(line, pageW - padX, cursorY);
                    cursorY += lineHeight;
                });
                cursorY += noteGap;
            });

            return outCanvas;
        }

        function getSelectedPrintPageNumbers() {
            if (!state.pdfDoc) return [];
            if (printRangeMode === 'current') {
                return [state.currentPage];
            }
            if (printRangeMode === 'spread') {
                const pages = [state.currentPage];
                if (state.spreadMode === 2 && state.currentPage + 1 <= state.totalPages) {
                    pages.push(state.currentPage + 1);
                }
                return pages;
            }
            const startInput = parseInt(document.getElementById('printRangeStart').value, 10) || state.currentPage;
            const endInput = parseInt(document.getElementById('printRangeEnd').value, 10) || startInput;
            const s = Math.max(1, Math.min(state.totalPages, Math.min(startInput, endInput)));
            const e = Math.max(1, Math.min(state.totalPages, Math.max(startInput, endInput)));
            const list = [];
            for (let p = s; p <= e && list.length < 20; p++) {
                list.push(p);
            }
            return list;
        }

        async function downloadFile(filename, content, mimeType) {
            if (window.desktopAPI?.saveFile) {
                let bytes;
                if (content instanceof Blob) bytes = new Uint8Array(await content.arrayBuffer());
                else if (content instanceof Uint8Array) bytes = content;
                else if (content instanceof ArrayBuffer) bytes = new Uint8Array(content);
                else bytes = new TextEncoder().encode(String(content));
                return window.desktopAPI.saveFile(filename, bytes);
            }
            const blob = new Blob([content], { type: mimeType });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1500);
            return { canceled: false, filename };
        }

        function getCleanStandaloneHtmlSource() {
            const clone = document.documentElement.cloneNode(true);
            clone.querySelectorAll('link[rel="manifest"]').forEach(el => el.remove());
            clone.querySelectorAll('#workspaceMenus details').forEach(menu => menu.removeAttribute('open'));
            clone.querySelectorAll('#workspaceMenus [data-needs-pdf]').forEach(command => { command.disabled = true; });
            const toastEl = clone.querySelector('#toastContainer');
            if (toastEl) toastEl.innerHTML = '';
            const printStaging = clone.querySelector('#printStagingArea');
            if (printStaging) printStaging.innerHTML = '';

            // Ensure modals and popovers are closed in the exported snapshot
            ['pinNoteModal', 'dafJumperModal', 'windowsDefaultModal', 'ocrModal', 'documentOcrModal', 'printExportModal', 'dafGridModal', 'ocrFloatingBar', 'hlPalettePopover', 'opticalLoupe'].forEach(id => {
                const m = clone.querySelector(`#${id}`);
                if (m) {
                    m.classList.add('hidden');
                    m.classList.remove('flex');
                }
            });

            // Reset viewport to clean Welcome Screen state even if exported while a Sefer is open
            const welcome = clone.querySelector('#welcomeScreen');
            if (welcome) welcome.classList.remove('hidden');
            ['bookViewport', 'centerDocControls', 'studyToolsBar', 'bottomHud', 'edgeFlipLeft', 'edgeFlipRight', 'openSeforimTabsBar', 'chavrusaSplitPane', 'readingProgressTrack'].forEach(id => {
                const el = clone.querySelector(`#${id}`);
                if (el) {
                    el.classList.add('hidden');
                    el.classList.remove('flex');
                }
            });
            const leftSb = clone.querySelector('#leftSidebar');
            if (leftSb) leftSb.classList.remove('collapsed');
            const rightSb = clone.querySelector('#rightSidebar');
            if (rightSb) rightSb.classList.add('collapsed');

            return '<!DOCTYPE html>\n' + clone.outerHTML;
        }

        async function downloadStandaloneHtmlFile() {
            try {
                const result = await downloadFile('OtzarSeforimReader.html', getCleanStandaloneHtmlSource(), 'text/html;charset=utf-8');
                if (!result?.canceled) showToast('Saved OtzarSeforimReader.html');
            } catch (error) {
                console.error('Standalone HTML export failed:', error);
                showToast('Could not save standalone HTML file.');
            }
        }

        function createMinimalZipBlob(files) {
            const encoder = new TextEncoder();
            const crcTable = new Uint32Array(256);
            for (let i = 0; i < 256; i++) {
                let c = i;
                for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
                crcTable[i] = c;
            }
            const crc32 = (bytes) => {
                let crc = 0xFFFFFFFF;
                for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
                return (crc ^ 0xFFFFFFFF) >>> 0;
            };

            const localParts = [];
            const centralParts = [];
            let offset = 0;

            for (const f of files) {
                const nameBytes = encoder.encode(f.name);
                const dataBytes = typeof f.content === 'string' ? encoder.encode(f.content) : f.content;
                const crc = crc32(dataBytes);

                const localHeader = new Uint8Array(30 + nameBytes.length);
                const lv = new DataView(localHeader.buffer);
                lv.setUint32(0, 0x04034b50, true);
                lv.setUint16(4, 20, true);
                lv.setUint16(6, 0x0800, true);
                lv.setUint16(8, 0, true);
                lv.setUint16(10, 0, true);
                lv.setUint16(12, 0, true);
                lv.setUint32(14, crc, true);
                lv.setUint32(18, dataBytes.length, true);
                lv.setUint32(22, dataBytes.length, true);
                lv.setUint16(26, nameBytes.length, true);
                lv.setUint16(28, 0, true);
                localHeader.set(nameBytes, 30);

                localParts.push(localHeader, dataBytes);

                const centralHeader = new Uint8Array(46 + nameBytes.length);
                const cv = new DataView(centralHeader.buffer);
                cv.setUint32(0, 0x02014b50, true);
                cv.setUint16(4, 20, true);
                cv.setUint16(6, 20, true);
                cv.setUint16(8, 0x0800, true);
                cv.setUint16(10, 0, true);
                cv.setUint16(12, 0, true);
                cv.setUint16(14, 0, true);
                cv.setUint32(16, crc, true);
                cv.setUint32(20, dataBytes.length, true);
                cv.setUint32(24, dataBytes.length, true);
                cv.setUint16(28, nameBytes.length, true);
                cv.setUint16(30, 0, true);
                cv.setUint16(32, 0, true);
                cv.setUint16(34, 0, true);
                cv.setUint16(36, 0, true);
                cv.setUint32(38, 0, true);
                cv.setUint32(42, offset, true);
                centralHeader.set(nameBytes, 46);

                centralParts.push(centralHeader);
                offset += localHeader.length + dataBytes.length;
            }

            const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
            const eocd = new Uint8Array(22);
            const ev = new DataView(eocd.buffer);
            ev.setUint32(0, 0x06054b50, true);
            ev.setUint16(4, 0, true);
            ev.setUint16(6, 0, true);
            ev.setUint16(8, files.length, true);
            ev.setUint16(10, files.length, true);
            ev.setUint32(12, centralSize, true);
            ev.setUint32(16, offset, true);
            ev.setUint16(20, 0, true);

            return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
        }

        function downloadSelfContainedExeBuilder() {
            const cleanHtml = getCleanStandaloneHtmlSource();

            const createDesktopAppVbs = [
                'Set fso = CreateObject("Scripting.FileSystemObject")',
                'Set sh = CreateObject("WScript.Shell")',
                'appDir = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\\OtzarSeforim"',
                'If Not fso.FolderExists(appDir) Then fso.CreateFolder(appDir)',
                'srcHtml = fso.GetParentFolderName(WScript.ScriptFullName) & "\\OtzarSeforimReader.html"',
                'dstHtml = appDir & "\\OtzarSeforimReader.html"',
                'If fso.FileExists(srcHtml) Then fso.CopyFile srcHtml, dstHtml, True',
                'desktopLnk = sh.SpecialFolders("Desktop") & "\\Otzar Seforim.lnk"',
                'Set lnk = sh.CreateShortcut(desktopLnk)',
                'lnk.TargetPath = dstHtml',
                'lnk.WorkingDirectory = appDir',
                'lnk.Description = "Otzar Seforim PDF Reader"',
                'lnk.Save',
                'MsgBox "Otzar Seforim has been updated and installed on your Desktop! All your saved Seforim, bookmarks, and notes are preserved.", 64, "Otzar Seforim Updated"',
                'sh.Run """" & desktopLnk & """", 1, False'
            ].join('\r\n');

            const readmeTxt = [
                'Otzar Seforim (אוצר הספרים) — Desktop Setup & Updater',
                '==============================================================',
                '1. Extract all files from this ZIP folder.',
                '2. Double-click "Create_Desktop_App.vbs" to install or update your Desktop app.',
                '   It creates a direct shortcut to OtzarSeforimReader.html using your default browser (no MS Edge process used).',
                '   Your saved Seforim, bookmarks, highlights, and notes are stored in your browser profile and stay intact when updating.'
            ].join('\r\n');

            const zipBlob = createMinimalZipBlob([
                { name: 'OtzarSeforimReader.html', content: cleanHtml },
                { name: 'Create_Desktop_App.vbs', content: createDesktopAppVbs },
                { name: 'README.txt', content: readmeTxt }
            ]);

            const url = URL.createObjectURL(zipBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'OtzarSeforim_Windows.zip';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1500);
            showToast('Downloaded OtzarSeforim_Windows.zip (Safe ZIP package)');
        }

        // =========================================================================
        // 12. INSTALLABLE APP, UPDATE CHECKS & WINDOWS FILE EXPLORER LAUNCH HANDLER
        // =========================================================================
        let deferredPwaPrompt = null;
        const APP_BUILD_ID = document.querySelector('meta[name="app-build-id"]')?.content || 'development';
        const appBaseUrl = new URL('./', window.location.href);
        let announcedAppBuildId = null;
        let dismissedAppBuildId = null;

        function showAppUpdateNotice(buildId) {
            announcedAppBuildId = buildId;
            if (dismissedAppBuildId !== buildId) document.getElementById('appUpdateNotice')?.classList.remove('hidden');
        }

        async function checkForAppUpdate() {
            if (APP_BUILD_ID === '__APP_BUILD_ID__' || APP_BUILD_ID === 'development' || !navigator.onLine) return;
            try {
                const versionUrl = new URL('app-version.json', appBaseUrl);
                versionUrl.searchParams.set('check', String(Date.now()));
                const response = await fetch(versionUrl, { cache: 'no-store' });
                if (!response.ok) return;
                const info = await response.json();
                if (info.version && info.version !== APP_BUILD_ID) showAppUpdateNotice(info.version);
            } catch (e) {
                // Update checks are best-effort; the installed app keeps working offline.
            }
        }

        function initWorkspaceMenus() {
            const navigation = document.getElementById('workspaceMenus');
            if (!navigation) return;
            const menus = [...navigation.querySelectorAll('details')];

            function closeMenus(except = null) {
                menus.forEach(menu => {
                    if (menu !== except) menu.open = false;
                });
            }

            for (const menu of menus) {
                const trigger = menu.querySelector('summary');
                trigger.addEventListener('click', () => closeMenus(menu));
                trigger.addEventListener('pointerenter', event => {
                    if (event.pointerType === 'mouse' && menus.some(item => item.open)) {
                        closeMenus(menu);
                        menu.open = true;
                    }
                });
            }

            document.addEventListener('click', event => {
                const command = event.target.closest('button[data-command]');
                if (command) {
                    const menu = command.closest('details');
                    if (menu) menu.querySelector('summary').focus();
                    closeMenus();
                    document.getElementById(command.dataset.command)?.click();
                } else if (!navigation.contains(event.target)) {
                    closeMenus();
                }
            });

            document.addEventListener('focusin', event => {
                if (!navigation.contains(event.target)) closeMenus();
            });

            document.addEventListener('keydown', event => {
                if (event.key === 'Escape') {
                    const openMenu = menus.find(menu => menu.open);
                    if (!openMenu) return;
                    event.preventDefault();
                    closeMenus();
                    openMenu.querySelector('summary').focus();
                } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'o') {
                    event.preventDefault();
                    closeMenus();
                    document.getElementById('pdfFileInput').click();
                }
            });
        }

        function initNativeAppIntegration() {
            const isDesktopApp = Boolean(window.desktopAPI);
            document.querySelector('#workspaceMenus [data-command="btnCheckForUpdates"]')?.toggleAttribute('hidden', !isDesktopApp);
            if (isDesktopApp) {
                document.getElementById('btnInstallPwaAction')?.classList.add('hidden');
                const updateButton = document.getElementById('btnCheckForUpdates');
                if (updateButton) {
                    updateButton.classList.remove('hidden');
                    updateButton.style.display = 'inline-flex';
                    updateButton.addEventListener('click', async () => {
                        const label = updateButton.querySelector('span');
                        updateButton.disabled = true;
                        if (label) label.textContent = 'Checking…';
                        try {
                            const result = await window.desktopAPI.checkForUpdates();
                            if (result?.status === 'up-to-date') {
                                showToast("You're using the latest version.");
                            } else if (['available', 'downloading', 'ready'].includes(result?.status)) {
                                // The updater event owns the download notification and restart prompt.
                            } else if (result?.status === 'checking') {
                                showToast('An update check is already running.');
                            } else if (result?.status === 'not-installed') {
                                showToast('Updates are available in the installed Windows app.');
                            } else {
                                showToast("Couldn't check for updates. Please try again.");
                            }
                        } catch (_) {
                            showToast("Couldn't check for updates. Please try again.");
                        } finally {
                            updateButton.disabled = false;
                            if (label) label.textContent = 'Check for Updates';
                        }
                    });
                }
                window.desktopAPI.onUpdateStatus((status) => {
                    if (status?.status === 'downloading') {
                        showToast('An update is available. Downloading it now…');
                    } else if (status?.status === 'error') {
                        showToast("Couldn't download or install the update. Please try again.");
                    }
                });
                window.desktopAPI.onOpenPdf(({ name, bytes, forcePageMode }) => {
                    if (name && bytes) loadPdfFromBytes(new Uint8Array(bytes), name, null, { forcePageMode: forcePageMode === true });
                });
            } else {
                document.querySelector('[data-engine="heb_combined"]')?.classList.add('hidden');
            }

            if (!isDesktopApp && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
                const serviceWorkerUrl = new URL('service-worker.js', appBaseUrl);
                navigator.serviceWorker.register(serviceWorkerUrl, { scope: appBaseUrl.pathname })
                    .then(() => checkForAppUpdate())
                    .catch((e) => console.warn('App update support could not start:', e));
                window.setInterval(checkForAppUpdate, 5 * 60 * 1000);
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState === 'visible') checkForAppUpdate();
                });
            }

            document.getElementById('btnApplyAppUpdate')?.addEventListener('click', () => window.location.reload());
            document.getElementById('btnDismissAppUpdate')?.addEventListener('click', () => {
                dismissedAppBuildId = announcedAppBuildId;
                document.getElementById('appUpdateNotice')?.classList.add('hidden');
            });

            window.addEventListener('beforeinstallprompt', (e) => {
                e.preventDefault();
                deferredPwaPrompt = e;
            });

            window.addEventListener('appinstalled', () => {
                document.getElementById('btnInstallPwaAction')?.classList.add('hidden');
                showToast('Otzar Seforim was installed. It checks for updates when you open it.');
            });

            if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) {
                document.getElementById('btnInstallPwaAction')?.classList.add('hidden');
            }

            if ('launchQueue' in window) {
                window.launchQueue.setConsumer(async (launchParams) => {
                    if (!launchParams.files || launchParams.files.length === 0) return;
                    const fileHandle = launchParams.files[0];
                    const file = await fileHandle.getFile();
                    const buf = await file.arrayBuffer();
                    await loadPdfFromBytes(new Uint8Array(buf), file.name);
                });
            }

            const params = new URLSearchParams(window.location.search);
            const openFilePath = params.get('filepath');
            const openParam = params.get('open');

            if (openFilePath) {
                setTimeout(async () => {
                    try {
                        const res = await fetch(`http://127.0.0.1:49172/file?path=${encodeURIComponent(openFilePath)}`);
                        if (res.ok) {
                            const buf = await res.arrayBuffer();
                            const title = openParam || openFilePath.split(/[\\/]/).pop();
                            await loadPdfFromBytes(new Uint8Array(buf), title);
                            return;
                        }
                    } catch (e) {}
                }, 350);
            } else if (openParam) {
                setTimeout(async () => {
                    const recents = await getAllRecents();
                    const match = recents.find(r =>
                        openParam.toLowerCase().includes(r.title.toLowerCase()) ||
                        r.title.toLowerCase().includes(openParam.replace(/\.pdf$/i, '').toLowerCase())
                    );
                    if (match && match.pdfBytes) {
                        await loadPdfFromBytes(match.pdfBytes, match.title, match.id);
                    }
                }, 250);
            }
        }

        // =========================================================================
        // 13. EVENT LISTENERS & KEYBOARD SHORTCUTS
        // =========================================================================
        const initializeReader = async () => {
            window.__readerInitStage = 'reader-initialization-started';
            await openDatabase();
            window.__readerInitStage = 'database-opened';
            await renderRecentsList();
            window.__readerInitStage = 'recents-rendered';

            // Sync saved preferences to UI
            updateSidebarUI();
            updateDirectionUI();
            updateSpreadUI();
            applyPaperTone(state.paperTone);
            updateHighlightStyle();
            els.pageTurnSensitivity.value = state.pageTurnSensitivity;
            els.pageTurnSensitivity.addEventListener('change', () => {
                state.pageTurnSensitivity = els.pageTurnSensitivity.value === 'careful' ? 'careful' : 'responsive';
                savePreferences();
            });
            const autoHideBtn = document.getElementById('prefToggleAutoHideSidebar');
            if (autoHideBtn) {
                autoHideBtn.classList.toggle('active', state.autoHideSidebar);
                autoHideBtn.setAttribute('aria-checked', String(state.autoHideSidebar));
            }
            document.querySelectorAll('.ocr-engine-btn').forEach(b => {
                b.classList.toggle('active', b.dataset.engine === selectedOcrEngine);
            });
            const advancedOcrOptions = document.querySelector('.ocr-advanced-models');
            if (advancedOcrOptions) advancedOcrOptions.open = !['otzaria_hybrid', 'heb_best', 'eng_best', 'heb_eng', 'heocr_phist'].includes(selectedOcrEngine);

            attachHighlighterEvents(els.hlCanvasA);
            attachHighlighterEvents(els.hlCanvasB);
            attachPinPlacementEvents(els.pageSlotA, els.hlCanvasA);
            attachPinPlacementEvents(els.pageSlotB, els.hlCanvasB);
            attachOcrSelectionEvents(document.getElementById('ocrCanvasA'), els.pdfCanvasA);
            attachOcrSelectionEvents(document.getElementById('ocrCanvasB'), els.pdfCanvasB);
            initPinchAndPanGestures();

            els.btnToggleLeftSidebar.addEventListener('click', () => {
                setSidebarOpen('left', !state.leftSidebarOpen);
            });
            els.btnToggleRightSidebar.addEventListener('click', () => {
                setSidebarOpen('right', !state.rightSidebarOpen);
            });

            document.querySelectorAll('.left-tab-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    document.querySelectorAll('.left-tab-btn').forEach(b => {
                        b.className = 'left-tab-btn py-1.5 px-1.5 rounded-md text-[11px] font-medium text-stone-500 hover:text-stone-800 transition';
                    });
                    btn.className = 'left-tab-btn py-1.5 px-1.5 rounded-md text-[11px] font-medium bg-white text-stone-900 shadow-sm transition';

                    const tab = btn.dataset.leftTab;
                    document.getElementById('tabPanelRecents').classList.toggle('hidden', tab !== 'recents');
                    document.getElementById('tabPanelBookmarks').classList.toggle('hidden', tab !== 'bookmarks');
                });
            });

            els.pdfFileInput.addEventListener('change', async (e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = '';
                if (files.length === 0) return;
                const first = files[0];
                const buf = await first.arrayBuffer();
                await loadPdfFromBytes(new Uint8Array(buf), first.name);

                for (let i = 1; i < files.length; i++) {
                    const f = files[i];
                    const b = new Uint8Array(await f.arrayBuffer());
                    const { id } = await resolveSeferIdentity(b, f.name);
                    await upsertRecentSefer(id, f.name.replace(/\.pdf$/i, ''), 0, b);
                }
            });

            // Chavrusa Split-View Controls
            document.getElementById('btnToggleSplitChavrusa')?.addEventListener('click', () => {
                toggleChavrusaSplitView();
            });
            document.getElementById('btnCloseSplitPane')?.addEventListener('click', () => {
                toggleChavrusaSplitView(false);
            });
            document.getElementById('splitSeferSelector')?.addEventListener('change', async (e) => {
                await loadCompanionSplitSefer(e.target.value);
            });
            document.getElementById('btnSplitPrev')?.addEventListener('click', async () => {
                if (!state.splitPdfDoc) return;
                if (state.splitCurrentPage < state.splitTotalPages) {
                    state.splitCurrentPage++;
                    const splitTab = state.openTabs.find(t => t.id === state.splitSeferId);
                    if (splitTab) splitTab.currentPage = state.splitCurrentPage;
                    renderOpenSeforimTabs();
                    await renderCompanionSplitPage();
                }
            });
            document.getElementById('btnSplitNext')?.addEventListener('click', async () => {
                if (!state.splitPdfDoc) return;
                if (state.splitCurrentPage > 1) {
                    state.splitCurrentPage--;
                    const splitTab = state.openTabs.find(t => t.id === state.splitSeferId);
                    if (splitTab) splitTab.currentPage = state.splitCurrentPage;
                    renderOpenSeforimTabs();
                    await renderCompanionSplitPage();
                }
            });

            // Daf Overview Grid Controls
            document.getElementById('btnToggleDafGrid')?.addEventListener('click', openDafOverviewGrid);
            document.getElementById('btnBottomDafGrid')?.addEventListener('click', openDafOverviewGrid);
            document.getElementById('btnCloseDafGridModal')?.addEventListener('click', () => {
                document.getElementById('dafGridModal')?.classList.add('hidden');
            });
            document.querySelectorAll('.daf-grid-filter-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    dafGridFilter = btn.dataset.gridFilter;
                    document.querySelectorAll('.daf-grid-filter-btn').forEach(b => {
                        b.classList.toggle('active', b.dataset.gridFilter === dafGridFilter);
                    });
                    renderDafOverviewGrid();
                });
            });

            els.btnScanFolder.addEventListener('click', async () => {
                if ('showDirectoryPicker' in window) {
                    try {
                        const dirHandle = await window.showDirectoryPicker();
                        state.folderFiles = [];
                        for await (const entry of dirHandle.values()) {
                            if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.pdf')) {
                                state.folderFiles.push({ name: entry.name, handle: entry });
                            }
                        }
                        renderFolderFiles();
                        return;
                    } catch (e) {}
                }
                els.folderInputFallback.click();
            });

            els.folderInputFallback.addEventListener('change', (e) => {
                const files = Array.from(e.target.files || []).filter(f => f.name.toLowerCase().endsWith('.pdf'));
                state.folderFiles = files.map(f => ({ name: f.name, fileObj: f }));
                renderFolderFiles();
            });

            function renderFolderFiles(filter = '') {
                els.folderLibrarySection.classList.remove('hidden');
                els.folderLibrarySection.classList.add('flex');
                els.folderCountBadge.textContent = state.folderFiles.length;
                els.folderFilesList.innerHTML = '';

                const q = filter.trim().toLowerCase();
                state.folderFiles
                    .filter(f => !q || f.name.toLowerCase().includes(q))
                    .forEach(item => {
                        const div = document.createElement('div');
                        div.className = 'p-2 rounded-md hover:bg-stone-100 text-xs text-stone-700 truncate cursor-pointer hebrew-serif';
                        div.dir = 'auto';
                        div.textContent = item.name.replace(/\.pdf$/i, '');
                        div.addEventListener('click', async () => {
                            const file = item.fileObj || (await item.handle.getFile());
                            const buf = await file.arrayBuffer();
                            await loadPdfFromBytes(new Uint8Array(buf), file.name);
                        });
                        els.folderFilesList.appendChild(div);
                    });
            }

            els.folderFilterInput.addEventListener('input', (e) => renderFolderFiles(e.target.value));

            window.addEventListener('dragover', (e) => {
                e.preventDefault();
                els.dropZoneOverlay.style.opacity = '1';
            });
            window.addEventListener('dragleave', (e) => {
                if (e.target === document.documentElement || e.clientX <= 0 || e.clientY <= 0) {
                    els.dropZoneOverlay.style.opacity = '0';
                }
            });
            window.addEventListener('drop', async (e) => {
                e.preventDefault();
                els.dropZoneOverlay.style.opacity = '0';
                const files = Array.from(e.dataTransfer?.files || []).filter(f => f.name.toLowerCase().endsWith('.pdf'));
                if (files.length > 0) {
                    const buf = await files[0].arrayBuffer();
                    await loadPdfFromBytes(new Uint8Array(buf), files[0].name);
                }
            });

            els.btnStepLeft.addEventListener('click', handleLeftArrowAction);
            els.btnStepRight.addEventListener('click', handleRightArrowAction);
            els.edgeFlipLeft.addEventListener('click', handleLeftArrowAction);
            els.edgeFlipRight.addEventListener('click', handleRightArrowAction);

            document.getElementById('btnReturnJump')?.addEventListener('click', () => {
                if (state.previousJumpPage) {
                    const target = state.previousJumpPage;
                    state.previousJumpPage = null;
                    const btn = document.getElementById('btnReturnJump');
                    btn.classList.add('hidden');
                    btn.classList.remove('flex');
                    goToPage(target, false);
                }
            });

            els.pageNumberInput.addEventListener('change', (e) => {
                goToPage(parseInt(e.target.value, 10) || 1);
            });
            initPageScrubberPreview();
            els.pageScrubber.addEventListener('pointerdown', () => { pageScrubberDragging = true; });
            window.addEventListener('pointerup', () => { pageScrubberDragging = false; });
            const cancelScrubber = () => {
                if (!pageScrubberDragging) return;
                pageScrubberDragging = false;
                syncPageScrubber(state.currentPage);
            };
            els.pageScrubber.addEventListener('pointercancel', cancelScrubber);
            window.addEventListener('blur', cancelScrubber);
            els.pageScrubber.addEventListener('input', (e) => {
                const previewPage = Math.min(state.totalPages, Math.max(1, parseInt(e.target.value, 10) || 1));
                const label = document.getElementById('pageScrubberLabel');
                if (label) label.textContent = `${previewPage} / ${state.totalPages}`;
            });
            els.pageScrubber.addEventListener('change', (e) => {
                const page = parseInt(e.target.value, 10) || 1;
                pageScrubberDragging = false;
                goToPage(page, false);
            });

            els.btnToggleDirection.addEventListener('click', () => {
                state.isRTL = !state.isRTL;
                updateDirectionUI();
                savePreferences();
                renderSpread();
            });
            els.btnToggleSpread.addEventListener('click', () => {
                state.readingMode = 'pages';
                state.spreadMode = state.spreadMode === 1 ? 2 : 1;
                updateReadingModeUI();
                updateSpreadUI();
                savePreferences();
                saveSeferMetadata();
                renderSpread();
            });
            els.btnToggleScroll.addEventListener('click', () => {
                clearTimeout(pinchSettleTimer);
                pinchSettleTimer = null;
                state.isPanning = false;
                resetPanOffset();
                state.readingMode = state.readingMode === 'scroll' ? 'pages' : 'scroll';
                updateReadingModeUI();
                savePreferences();
                saveSeferMetadata();
                renderSpread();
            });

            els.btnZoomIn.addEventListener('click', () => setZoom((pendingZoom ?? state.zoom) + 0.05));
            els.btnZoomOut.addEventListener('click', () => setZoom((pendingZoom ?? state.zoom) - 0.05));
            document.getElementById('zoomPercentLabel')?.addEventListener('click', () => setZoom(1));
            els.zoomSlider?.addEventListener('input', (e) => {
                schedulePinchSettleRender(Number(e.target.value) / 100);
            });
            els.btnFitPage.addEventListener('click', () => fitZoom('height'));
            document.getElementById('btnFitWidth').addEventListener('click', () => fitZoom('width'));
            const toggleCropMargins = () => {
                state.trimMargins = !state.trimMargins;
                applyTrimMarginsUI();
                saveSeferMetadata();
                showToast(state.trimMargins ? 'הוגדל (Cropped white margins)' : 'רגיל (Normal margins)');
            };
            document.getElementById('btnTrimMargins').addEventListener('click', toggleCropMargins);
            document.getElementById('btnSettingsTrimMargins')?.addEventListener('click', toggleCropMargins);

            // Bookmarks vs PDF Outline sub-tabs
            const btnSubTabSavedBm = document.getElementById('btnSubTabSavedBm');
            const btnSubTabOutline = document.getElementById('btnSubTabOutline');
            if (btnSubTabSavedBm && btnSubTabOutline) {
                btnSubTabSavedBm.addEventListener('click', () => {
                    btnSubTabSavedBm.classList.add('active');
                    btnSubTabOutline.classList.remove('active');
                    els.bookmarksList.classList.remove('hidden');
                    document.getElementById('outlineList').classList.add('hidden');
                });
                btnSubTabOutline.addEventListener('click', () => {
                    btnSubTabOutline.classList.add('active');
                    btnSubTabSavedBm.classList.remove('active');
                    els.bookmarksList.classList.add('hidden');
                    document.getElementById('outlineList').classList.remove('hidden');
                });
            }

            els.btnToolRead?.addEventListener('click', () => setTool('read'));
            els.btnToolHighlight?.addEventListener('click', () => setTool(state.activeTool === 'highlight' ? 'read' : 'highlight'));
            els.btnToolNote?.addEventListener('click', () => setTool(state.activeTool === 'note' ? 'read' : 'note'));
            document.getElementById('btnToolOcr')?.addEventListener('click', () => {
                const next = state.activeTool === 'ocr' ? 'read' : 'ocr';
                setTool(next);
            });

            document.getElementById('btnQuickScanFullPage')?.addEventListener('click', async () => {
                if (!state.pdfDoc) return;
                await runHebrewOcrOnCanvasRegion(els.pdfCanvasA, null, state.currentPage, document.getElementById('ocrCanvasA'));
            });

            els.btnDocumentOcr.addEventListener('click', openDocumentOcr);
            els.btnStartDocumentOcr.addEventListener('click', () => void startDocumentOcr());
            els.btnStopDocumentOcr.addEventListener('click', requestStopDocumentOcr);
            els.btnSaveDocumentOcrPdf.addEventListener('click', () => void saveDocumentOcr('pdf'));
            els.btnSaveDocumentOcrText.addEventListener('click', () => void saveDocumentOcr('text'));
            els.btnCloseDocumentOcr.addEventListener('click', () => {
                if (!documentOcrJob?.running && !documentOcrSaving) els.documentOcrModal.classList.add('hidden');
            });

            document.getElementById('btnCloseOcrModal').addEventListener('click', () => {
                document.getElementById('ocrModal').classList.add('hidden');
            });

            document.querySelectorAll('.ocr-engine-btn').forEach(btn => {
                btn.addEventListener('click', async () => {
                    selectedOcrEngine = btn.dataset.engine;
                    state.ocrModelOverride = selectedOcrEngine;
                    await saveSeferMetadata();
                    document.querySelectorAll('.ocr-engine-btn').forEach(b => {
                        b.classList.toggle('active', b.dataset.engine === selectedOcrEngine);
                    });
                    const advancedOcrOptions = document.querySelector('.ocr-advanced-models');
                    if (advancedOcrOptions) advancedOcrOptions.open = !['otzaria_hybrid', 'heb_best', 'eng_best', 'heb_eng', 'heocr_phist'].includes(selectedOcrEngine);
                    if (lastOcrSourceCanvas) {
                        await runHebrewOcrOnCanvasRegion(lastOcrSourceCanvas, lastOcrSelectionRect, lastOcrPageNumber, lastOcrLogicalCanvas);
                    }
                });
            });

            document.getElementById('btnRerunOcr').addEventListener('click', async () => {
                if (lastOcrSourceCanvas) {
                    await runHebrewOcrOnCanvasRegion(lastOcrSourceCanvas, lastOcrSelectionRect, lastOcrPageNumber, lastOcrLogicalCanvas);
                }
            });

            const customTrainedInput = document.getElementById('customTrainedDataInput');
            if (customTrainedInput) {
                customTrainedInput.addEventListener('change', async (e) => {
                    const file = e.target.files?.[0];
                    if (!file || pageOcrRunning || documentOcrJob?.running) return;
                    try {
                        const buf = await file.arrayBuffer();
                        customTrainedDataBytes = new Uint8Array(buf);
                        const blob = new Blob([customTrainedDataBytes], { type: 'application/octet-stream' });
                        const blobUrl = URL.createObjectURL(blob);
                        if (tesseractWorkers['custom_local']) {
                            await tesseractWorkers['custom_local'].terminate();
                        }
                        const customWorker = await Tesseract.createWorker('heb', 1, {
                            langPath: blobUrl,
                            gzip: false
                        });
                        tesseractWorkers['custom_local'] = customWorker;
                        selectedOcrEngine = 'custom_local';
                        showToast(`Loaded custom model: ${file.name}`);
                        if (lastOcrSourceCanvas) {
                            await runHebrewOcrOnCanvasRegion(lastOcrSourceCanvas, lastOcrSelectionRect, lastOcrPageNumber, lastOcrLogicalCanvas);
                        }
                    } catch (err) {
                        showToast('Could not load .traineddata file.');
                    }
                });
            }

            document.getElementById('btnOcrFullPage').addEventListener('click', async () => {
                if (!state.pdfDoc) return;
                await runHebrewOcrOnCanvasRegion(els.pdfCanvasA, null, state.currentPage, document.getElementById('ocrCanvasA'));
            });
            document.getElementById('btnOcrCopy').addEventListener('click', () => {
                const txt = document.getElementById('ocrResultTextarea').value;
                if (!txt) return;
                const temp = document.createElement('textarea');
                temp.value = txt;
                document.body.appendChild(temp);
                temp.select();
                document.execCommand('copy');
                temp.remove();
                showToast('הטקסט הועתק ללוח (Copied)');
            });
            document.getElementById('btnOcrToHaarah').addEventListener('click', () => {
                const txt = document.getElementById('ocrResultTextarea').value.trim();
                if (!txt || !state.pdfDoc) return;
                state.haaros.push({
                    id: `note_${Date.now()}`,
                    page: lastOcrPageNumber || state.currentPage,
                    x: null,
                    y: null,
                    text: txt,
                    createdAt: Date.now()
                });
                document.getElementById('ocrModal').classList.add('hidden');
                setSidebarOpen('right', true);
                void persistAnnotationEdit([], 'נוסף להערות על הדף');
            });


            document.querySelectorAll('.hl-swatch').forEach(sw => {
                sw.addEventListener('click', () => {
                    state.highlightTint = sw.dataset.dot;
                    updateHighlightStyle();
                    savePreferences();
                    setTool('highlight');
                });
            });
            els.highlightDensity.addEventListener('input', () => {
                state.highlightDensity = Number(els.highlightDensity.value);
                updateHighlightStyle();
                savePreferences();
            });
            els.btnUndoHighlight.addEventListener('click', () => void undoLastHighlight());

            els.btnEraseHighlights.addEventListener('click', () => {
                if (!state.pdfDoc) return;
                const pages = [state.currentPage];
                if (state.readingMode === 'pages' && state.spreadMode === 2 && state.currentPage < state.totalPages) {
                    pages.push(state.currentPage + 1);
                }
                for (const page of pages) delete state.highlights[page];
                void persistAnnotationEdit(pages, 'Cleared highlights on this Daf');
            });

            els.btnFullscreen.addEventListener('click', () => {
                if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().catch(() => {});
                } else {
                    document.exitFullscreen().catch(() => {});
                }
            });

            document.getElementById('btnQuickAddBookmark').addEventListener('click', () => toggleBookmarkOnCurrentPage());

            els.btnSaveQuickHaarah.addEventListener('click', () => {
                if (!state.pdfDoc) return;
                const text = els.quickHaarahInput.value.trim();
                if (!text) return;
                state.haaros.push({
                    id: `note_${Date.now()}`,
                    page: state.currentPage,
                    x: null,
                    y: null,
                    text,
                    createdAt: Date.now()
                });
                els.quickHaarahInput.value = '';
                void persistAnnotationEdit([], 'Note saved');
            });

            document.getElementById('filterNotesPage').addEventListener('click', (e) => {
                state.notesFilter = 'page';
                e.target.className = 'font-semibold text-stone-900';
                document.getElementById('filterNotesAll').className = 'text-stone-400 hover:text-stone-700';
                renderHaarosList();
            });
            document.getElementById('filterNotesAll').addEventListener('click', (e) => {
                state.notesFilter = 'all';
                e.target.className = 'font-semibold text-stone-900';
                document.getElementById('filterNotesPage').className = 'text-stone-400 hover:text-stone-700';
                renderHaarosList();
            });

            const closePinModal = () => {
                els.pinNoteModal?.classList.add('hidden');
                state.pendingPinCoords = null;
                state.editingNoteId = null;
            };
            document.getElementById('btnClosePinModal')?.addEventListener('click', closePinModal);
            document.getElementById('btnCancelPinModal')?.addEventListener('click', closePinModal);
            document.getElementById('btnConfirmPinModal')?.addEventListener('click', () => {
                const text = els.modalPinTextarea?.value.trim();
                if (!text || !state.pendingPinCoords) return;

                if (state.editingNoteId) {
                    const target = state.haaros.find(h => h.id === state.editingNoteId);
                    if (target) target.text = text;
                } else {
                    state.haaros.push({
                        id: `pin_${Date.now()}`,
                        page: state.pendingPinCoords.page,
                        x: state.pendingPinCoords.x,
                        y: state.pendingPinCoords.y,
                        text,
                        createdAt: Date.now()
                    });
                }
                const page = state.pendingPinCoords.page;
                closePinModal();
                setTool('read');
                void persistAnnotationEdit([page]);
            });
            els.btnDeletePinNote?.addEventListener('click', () => {
                if (!state.editingNoteId || !state.pendingPinCoords) return;
                const page = state.pendingPinCoords.page;
                state.haaros = state.haaros.filter(h => h.id !== state.editingNoteId);
                closePinModal();
                void persistAnnotationEdit([page]);
            });

            const openDafModal = () => {
                if (!state.pdfDoc) return;
                els.gematriaDafInput.value = '';
                const offsetLbl = document.getElementById('dafOffsetStatusLabel');
                if (offsetLbl) {
                    offsetLbl.textContent = `דף ב. starts on PDF p. ${(state.dafStartOffset || 0) + 1}`;
                }
                els.dafJumperModal.classList.remove('hidden');
                setTimeout(() => els.gematriaDafInput.focus(), 50);
            };
            els.dafBadgeHebrew.addEventListener('click', openDafModal);
            document.getElementById('btnCloseDafModal').addEventListener('click', () => {
                els.dafJumperModal.classList.add('hidden');
            });
            document.getElementById('btnConfirmDafJump').addEventListener('click', () => {
                const page = parseHebrewGematriaInput(els.gematriaDafInput.value);
                if (page) {
                    goToPage(page);
                    els.dafJumperModal.classList.add('hidden');
                }
            });
            document.getElementById('btnSetCurrentAsDafBet')?.addEventListener('click', () => {
                if (!state.pdfDoc) return;
                state.dafStartOffset = state.currentPage - 1;
                const offsetLbl = document.getElementById('dafOffsetStatusLabel');
                if (offsetLbl) offsetLbl.textContent = `דף ב. starts on PDF p. ${state.currentPage}`;
                renderSpread();
                showToast(`Calibrated: PDF page ${state.currentPage} is now דף ב.`);
                els.dafJumperModal.classList.add('hidden');
            });
            document.getElementById('btnResetDafOffset')?.addEventListener('click', () => {
                if (!state.pdfDoc) return;
                state.dafStartOffset = 0;
                const offsetLbl = document.getElementById('dafOffsetStatusLabel');
                if (offsetLbl) offsetLbl.textContent = 'דף ב. starts on PDF p. 1';
                renderSpread();
                showToast('Reset Daf numbering to PDF page 1');
            });
            els.gematriaDafInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') document.getElementById('btnConfirmDafJump').click();
            });

            document.getElementById('btnExportHaaros').addEventListener('click', async () => {
                if (!state.pdfDoc || state.haaros.length === 0) {
                    showToast('No notes to export yet.');
                    return;
                }
                const lines = [`# הערות וחידושים — ${state.seferTitle}`, ''];
                const sorted = [...state.haaros].sort((a, b) => a.page - b.page);
                sorted.forEach(h => {
                    lines.push(`### ${pageToDafLabel(h.page)} (עמוד ${h.page})`);
                    lines.push(h.text);
                    lines.push('');
                });
                try {
                    const result = await downloadFile(`${state.seferTitle}_Haaros.md`, lines.join('\r\n'), 'text/markdown;charset=utf-8');
                    if (!result?.canceled) showToast('Exported notes');
                } catch (error) {
                    console.error('Notes export failed:', error);
                    showToast('Could not export notes.');
                }
            });

            // Print & Export Annotated Daf Modal Wiring
            const printModal = document.getElementById('printExportModal');
            const openPrintExportModal = () => {
                if (!state.pdfDoc) return;
                document.getElementById('printModalSubLabel').textContent = `${state.seferTitle} • ${pageToDafLabel(state.currentPage)}`;
                document.getElementById('printRangeStart').value = state.currentPage;
                document.getElementById('printRangeEnd').value = Math.min(state.totalPages, state.currentPage + (state.spreadMode === 2 ? 1 : 0));
                printModal.classList.remove('hidden');
            };

            document.getElementById('btnOpenPrintModal')?.addEventListener('click', openPrintExportModal);
            document.getElementById('btnClosePrintModal')?.addEventListener('click', () => {
                printModal.classList.add('hidden');
            });

            const printRangeButtons = document.querySelectorAll('.print-range-btn');
            if (printRangeButtons.length > 0) {
                printRangeButtons.forEach(btn => {
                    btn.addEventListener('click', () => {
                        printRangeMode = btn.dataset.printRange;
                        printRangeButtons.forEach(b => {
                            b.classList.toggle('active', b.dataset.printRange === printRangeMode);
                        });
                        const customRow = document.getElementById('printCustomRangeRow');
                        if (customRow) {
                            customRow.classList.toggle('hidden', printRangeMode !== 'custom');
                            customRow.classList.toggle('flex', printRangeMode === 'custom');
                        }
                    });
                });
            }

            const togglePrintHighlightsBtn = document.getElementById('togglePrintHighlights');
            if (togglePrintHighlightsBtn) {
                togglePrintHighlightsBtn.addEventListener('click', (e) => {
                    printIncludeHighlights = !printIncludeHighlights;
                    e.currentTarget.classList.toggle('active', printIncludeHighlights);
                    e.currentTarget.setAttribute('aria-checked', String(printIncludeHighlights));
                });
            }

            const togglePrintNotesBtn = document.getElementById('togglePrintNotes');
            if (togglePrintNotesBtn) {
                togglePrintNotesBtn.addEventListener('click', (e) => {
                    printIncludeNotes = !printIncludeNotes;
                    e.currentTarget.classList.toggle('active', printIncludeNotes);
                    e.currentTarget.setAttribute('aria-checked', String(printIncludeNotes));
                });
            }

            const setPrintBusy = (busy, msg = '') => {
                const wrap = document.getElementById('printExportStatusWrap');
                const txt = document.getElementById('printExportStatusText');
                if (!wrap || !txt) return;
                wrap.classList.toggle('hidden', !busy);
                wrap.classList.toggle('flex', busy);
                if (msg) txt.textContent = msg;
            };

            document.getElementById('btnExportAnnotatedPng')?.addEventListener('click', async () => {
                if (!state.pdfDoc) return;
                setPrintBusy(true, 'Rendering high-resolution annotated PNG...');
                try {
                    const canvas = await renderAnnotatedPageCanvas(state.currentPage, {
                        includeHighlights: printIncludeHighlights,
                        includeNotes: printIncludeNotes,
                        scale: 3.2
                    });
                    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                    if (!blob) throw new Error('Could not encode the annotated page as PNG.');
                    const dafClean = pageToDafLabel(state.currentPage).replace(/[:.]/g, '');
                    const result = await downloadFile(`${state.seferTitle}_${dafClean}.png`, blob, 'image/png');
                    setPrintBusy(false);
                    if (result?.canceled) return;
                    printModal.classList.add('hidden');
                    showToast('Saved annotated Daf image (.PNG)');
                } catch (err) {
                    setPrintBusy(false);
                    showToast('Could not export image.');
                }
            });

            document.getElementById('btnExportAnnotatedPdf')?.addEventListener('click', async () => {
                if (!state.pdfDoc) return;
                const pages = getSelectedPrintPageNumbers();
                if (pages.length === 0) return;

                setPrintBusy(true, `Building annotated PDF (${pages.length} page${pages.length > 1 ? 's' : ''})...`);
                try {
                    const { PDFDocument } = PDFLib;
                    const outPdf = await PDFDocument.create();

                    for (let i = 0; i < pages.length; i++) {
                        const pNum = pages[i];
                        setPrintBusy(true, `Rendering ${pageToDafLabel(pNum)} (${i + 1}/${pages.length})...`);
                        const canvas = await renderAnnotatedPageCanvas(pNum, {
                            includeHighlights: printIncludeHighlights,
                            includeNotes: printIncludeNotes,
                            scale: 3.0
                        });
                        const dataUrl = canvas.toDataURL('image/png');
                        const pngBytes = Uint8Array.from(atob(dataUrl.split(',')[1]), c => c.charCodeAt(0));
                        const pngImage = await outPdf.embedPng(pngBytes);
                        const sourcePage = await state.pdfDoc.getPage(pNum);
                        const pageSize = sourcePage.getViewport({ scale: 1 });
                        const pdfPage = outPdf.addPage([pageSize.width, pageSize.height]);
                        pdfPage.drawImage(pngImage, {
                            x: 0,
                            y: 0,
                            width: pageSize.width,
                            height: pageSize.height
                        });
                    }

                    const pdfBytes = await outPdf.save();
                    const dafClean = pageToDafLabel(pages[0]).replace(/[:.]/g, '');
                    const result = await downloadFile(`${state.seferTitle}_${dafClean}_Annotated.pdf`, pdfBytes, 'application/pdf');
                    setPrintBusy(false);
                    if (result?.canceled) return;
                    printModal.classList.add('hidden');
                    showToast('Exported annotated PDF');
                } catch (err) {
                    console.error('Export PDF error:', err);
                    setPrintBusy(false);
                    showToast('Failed to generate annotated PDF.');
                }
            });

            document.getElementById('btnPrintAnnotatedNow')?.addEventListener('click', async () => {
                if (!state.pdfDoc) return;
                const pages = getSelectedPrintPageNumbers();
                if (pages.length === 0) return;

                setPrintBusy(true, 'Preparing Shiur sheet for printing...');
                try {
                    const staging = document.getElementById('printStagingArea');
                    staging.innerHTML = '';

                    for (let i = 0; i < pages.length; i++) {
                        const pNum = pages[i];
                        setPrintBusy(true, `Formatting ${pageToDafLabel(pNum)} (${i + 1}/${pages.length})...`);
                        const canvas = await renderAnnotatedPageCanvas(pNum, {
                            includeHighlights: printIncludeHighlights,
                            includeNotes: printIncludeNotes,
                            scale: 3.0
                        });
                        const pageWrap = document.createElement('div');
                        pageWrap.className = 'print-daf-page';
                        const img = document.createElement('img');
                        img.src = canvas.toDataURL('image/png');
                        pageWrap.appendChild(img);
                        staging.appendChild(pageWrap);
                    }

                    setPrintBusy(false);
                    printModal.classList.add('hidden');
                    setTimeout(() => window.print(), 120);
                } catch (err) {
                    setPrintBusy(false);
                    showToast('Could not prepare print view.');
                }
            });

            els.readingContrast.addEventListener('input', () => applyReadingContrast(els.readingContrast.value));
            els.readingContrast.addEventListener('change', () => void saveSeferMetadata());
            els.btnResetReadingContrast.addEventListener('click', () => {
                applyReadingContrast(100);
                void saveSeferMetadata();
            });
            document.querySelectorAll('.paper-tone-card').forEach(btn => {
                btn.addEventListener('click', () => applyPaperTone(btn.dataset.paperTone));
            });

            const btnQuickPaperTone = document.getElementById('btnQuickPaperTone');
            if (btnQuickPaperTone) {
                btnQuickPaperTone.addEventListener('click', () => {
                    const order = ['none', 'sepia', 'contrast', 'dark'];
                    const next = order[(order.indexOf(state.paperTone) + 1) % order.length];
                    applyPaperTone(next);
                    const labels = { none: 'Daylight Paper', sepia: 'Warm Klaf Tone', contrast: 'Crisp Ink Contrast', dark: 'Midnight OLED Mode' };
                    showToast(labels[next]);
                });
            }

            document.getElementById('prefSpread1')?.addEventListener('click', () => {
                if (state.spreadMode !== 1) els.btnToggleSpread.click();
            });
            document.getElementById('prefSpread2')?.addEventListener('click', () => {
                if (state.spreadMode !== 2) els.btnToggleSpread.click();
            });
            document.getElementById('prefDirRtl')?.addEventListener('click', () => {
                if (!state.isRTL) els.btnToggleDirection.click();
            });
            document.getElementById('prefDirLtr')?.addEventListener('click', () => {
                if (state.isRTL) els.btnToggleDirection.click();
            });
            document.getElementById('prefToggleAutoHideSidebar')?.addEventListener('click', (e) => {
                state.autoHideSidebar = !state.autoHideSidebar;
                e.currentTarget.classList.toggle('active', state.autoHideSidebar);
                e.currentTarget.setAttribute('aria-checked', String(state.autoHideSidebar));
                savePreferences();
            });

            els.btnWindowsDefault?.addEventListener('click', () => {
                els.windowsDefaultModal.classList.remove('hidden');
            });
            document.getElementById('btnCloseWinModal').addEventListener('click', () => {
                els.windowsDefaultModal.classList.add('hidden');
            });

            document.getElementById('btnDownloadStandalone').addEventListener('click', downloadStandaloneHtmlFile);
            document.getElementById('btnEmailHtmlTop').addEventListener('click', downloadStandaloneHtmlFile);
            const btnDirectDownloadExe = document.getElementById('btnDirectDownloadExe');
            if (btnDirectDownloadExe) {
                btnDirectDownloadExe.addEventListener('click', downloadSelfContainedExeBuilder);
            }
            document.getElementById('btnDownloadBat').addEventListener('click', downloadSelfContainedExeBuilder);
            document.getElementById('btnInstallPwaAction').addEventListener('click', async () => {
                if (deferredPwaPrompt) {
                    deferredPwaPrompt.prompt();
                    await deferredPwaPrompt.userChoice;
                    deferredPwaPrompt = null;
                } else {
                    showToast('Use your browser menu to install or add Otzar Seforim to your Home Screen.');
                }
            });

            // Study metadata export/import (.JSON). PDF files and the OCR search index are not included.
            document.getElementById('btnExportBackupJson')?.addEventListener('click', async () => {
                try {
                    const db = await openDatabase();
                    const tx = db.transaction(STORE_META, 'readonly');
                    const req = tx.objectStore(STORE_META).getAll();
                    req.onsuccess = async () => {
                        const payload = {
                            app: 'OtzarSeforim',
                            version: '2026.1',
                            exportedAt: new Date().toISOString(),
                            seforimMetadata: req.result || []
                        };
                        try {
                            const result = await downloadFile(`OtzarSeforim_Study_Data_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2), 'application/json');
                            if (!result?.canceled) showToast('Exported study data. PDFs and search index are not included.');
                        } catch (error) {
                            console.error('Study data export failed:', error);
                            showToast('Could not export backup');
                        }
                    };
                } catch (e) {
                    showToast('Could not export backup');
                }
            });

            document.getElementById('importBackupJsonInput')?.addEventListener('change', async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                    const text = await file.text();
                    const data = JSON.parse(text);
                    if (!data || !Array.isArray(data.seforimMetadata)) {
                        showToast('Invalid backup file format');
                        return;
                    }
                    const db = await openDatabase();
                    const tx = db.transaction(STORE_META, 'readwrite');
                    const store = tx.objectStore(STORE_META);
                    data.seforimMetadata.forEach(item => {
                        if (item && item.seferId) store.put(item);
                    });
                    tx.oncomplete = async () => {
                        if (state.seferId) {
                            const updated = await loadSeferMetadata(state.seferId);
                            if (updated) {
                                state.bookmarks = updated.bookmarks || [];
                                state.haaros = updated.haaros || [];
                                state.highlights = updated.highlights || {};
                                state.dafStartOffset = updated.dafStartOffset || 0;
                                renderBookmarksList();
                                renderSpread();
                            }
                        }
                        showToast(`Restored study data for ${data.seforimMetadata.length} Seforim`);
                    };
                } catch (err) {
                    showToast('Failed to restore backup file');
                }
            });

            document.getElementById('btnClearRecents').addEventListener('click', async () => {
                const db = await openDatabase();
                const tx = db.transaction(STORE_RECENTS, 'readwrite');
                tx.objectStore(STORE_RECENTS).clear();
                tx.oncomplete = () => renderRecentsList();
            });

            window.addEventListener('keydown', (e) => {
                if (e.defaultPrevented) return;
                if (!els.documentOcrModal.classList.contains('hidden')) {
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        if (documentOcrJob?.running) requestStopDocumentOcr();
                        else if (!documentOcrSaving) els.documentOcrModal.classList.add('hidden');
                    }
                    return;
                }
                const tag = (e.target.tagName || '').toLowerCase();
                const textEditing = e.target.isContentEditable || tag === 'textarea' ||
                    (tag === 'input' && !['range', 'checkbox', 'radio', 'button'].includes(e.target.type));
                const modalOpen = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
                if (state.pdfDoc && !textEditing && !modalOpen && (e.ctrlKey || e.metaKey)
                    && !e.shiftKey && !e.altKey && (e.code === 'KeyZ' || e.key.toLowerCase() === 'z')) {
                    e.preventDefault();
                    void undoLastHighlight();
                    return;
                }
                if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) {
                    if (e.key === 'Escape') {
                        e.target.blur();
                        els.dafJumperModal.classList.add('hidden');
                        els.pinNoteModal.classList.add('hidden');
                        els.windowsDefaultModal.classList.add('hidden');
                        document.getElementById('ocrModal')?.classList.add('hidden');
                        document.getElementById('printExportModal')?.classList.add('hidden');
                        document.getElementById('dafGridModal')?.classList.add('hidden');
                    }
                    return;
                }

                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                    e.preventDefault();
                    openDafModal();
                    return;
                }

                if ((e.ctrlKey || e.metaKey) && e.key === ',') {
                    e.preventDefault();
                    els.windowsDefaultModal.classList.toggle('hidden');
                    return;
                }

                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
                    e.preventDefault();
                    toggleBookmarkOnCurrentPage();
                    return;
                }

                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
                    if (state.pdfDoc) {
                        e.preventDefault();
                        openPrintExportModal();
                        return;
                    }
                }

                if (!state.pdfDoc) return;

                if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && !e.ctrlKey && !e.metaKey) {
                    if (document.querySelector('.modal-backdrop:not(.hidden), #workspaceMenus details[open]')) return;
                    e.preventDefault();
                    const down = e.key === 'ArrowDown';
                    const viewport = state.readingMode === 'scroll' ? els.continuousScrollContainer : els.bookViewport;
                    viewport.scrollBy({ top: down ? 40 : -40, behavior: 'instant' });
                } else if (e.altKey && e.key === 'Backspace') {
                    e.preventDefault();
                    document.getElementById('btnReturnJump')?.click();
                } else if (e.key === 'ArrowLeft' && !modalOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    handleLeftArrowAction();
                } else if (e.key === 'ArrowRight' && !modalOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    handleRightArrowAction();
                } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    els.btnToggleSpread.click();
                } else if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    els.btnToolHighlight.click();
                } else if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    els.btnToolNote.click();
                } else if (e.key.toLowerCase() === 'o' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    document.getElementById('btnToolOcr').click();
                } else if (e.key.toLowerCase() === 'g' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    openDafModal();
                } else if (e.key.toLowerCase() === 'w' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    autoFitPageWidth();
                } else if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    document.getElementById('btnTrimMargins').click();
                } else if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    toggleChavrusaSplitView();
                } else if (e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    openDafOverviewGrid();
                } else if (e.key === '0' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    els.btnFitPage.click();
                } else if (e.key === '=' || e.key === '+') {
                    e.preventDefault();
                    setZoom((pendingZoom ?? state.zoom) + 0.05);
                } else if (e.key === '-') {
                    e.preventDefault();
                    setZoom((pendingZoom ?? state.zoom) - 0.05);
                } else if (e.key === 'Escape') {
                    setTool('read');
                    els.pinNoteModal.classList.add('hidden');
                    els.dafJumperModal.classList.add('hidden');
                    els.windowsDefaultModal.classList.add('hidden');
                    document.getElementById('ocrModal').classList.add('hidden');
                    document.getElementById('printExportModal')?.classList.add('hidden');
                    document.getElementById('dafGridModal')?.classList.add('hidden');
                }
            });

            // Signal native readiness only after every reader control and export handler is wired.
            window.__readerInitStage = 'registering-native-open-listener';
            initWorkspaceMenus();
            initNativeAppIntegration();
            window.__readerInitStage = 'reader-ready';
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initializeReader, { once: true });
        } else {
            void initializeReader();
        }
