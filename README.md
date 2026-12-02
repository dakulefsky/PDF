# Otzar Seforim (אוצר הספרים)

A PDF study reader for Seforim, available as a browser/PWA and as a standalone Windows desktop application.

## Windows desktop app

The Windows edition is a self-contained desktop application. Once installed, its reader and built-in tools work without an internet connection. The installer includes the application runtime, PDF engines and workers, interface CSS, icons, fonts, OCR engine, WebAssembly binaries, and OCR language models.

### Fully offline features

- PDF viewing, Daf navigation, one- and two-page spreads, continuous vertical scrolling, 50–600% zoom, Fit Width/Fit Height, pinch-to-zoom, and pan
- Bookmarks, highlights, pins, Ha'aros (study notes), reading preferences, and recent books
- PDF text-layer extraction and local Hebrew OCR, using the Windows Snipping Tool OneOCR engine when available and bundled Tesseract models as the offline fallback
- Full-book search indexes every usable embedded PDF text layer first; scanned pages and broken/garbled hidden text layers are left for OCR instead of being treated as reliable text The index is cached against the PDF's own fingerprint, so reopening an unchanged book does not rebuild it.
- Standard Hebrew, Rivok old-print Hebrew, Rashi-script, and combined Hebrew/Rashi OCR models
- Annotated PNG and PDF export, printing, and study-data import/export
- Native Windows File → Open Sefer (Ctrl+O), PDF file association, and opening PDFs from Windows Explorer
- Annotated PNG/PDF, Ha'aros Markdown, study-data JSON, and standalone HTML exports use a native Windows Save As dialog

The installer includes a small, self-contained OneOCR adapter. On Windows 11 it locates the existing Snipping Tool installation and copies the local OneOCR runtime files into the user's application-data folder; the OCR model and DLLs are not redistributed. If Snipping Tool's OneOCR runtime is unavailable or incompatible, the app falls back to its bundled Tesseract models. The installer also packages HeOCR P-hist v1.1 for historical unpointed Hebrew print and HeOCR Pointed v1.0 for vowelled print (both Apache-2.0, SHA-256 verified), the standard Hebrew model from the pinned `@tesseract.js-data/heb` npm dependency, Rivok Hebrew OCR v2.0 (SHA-256 verified), and DictaRashi for Rashi script (CC BY-NC 4.0). The desktop Hybrid mode first tries OneOCR, then compares against HeOCR P-hist v1.1 and Rivok; DictaRashi remains separately selectable. Model files are prepared at build time and installed locally; no model download occurs when the desktop app runs. The Windows app uses a local-only Content Security Policy and a loopback asset server, with no runtime CDN fallback.

### Build on Windows

Install Node.js 24, then run:

```powershell
npm install
npm start
```

Create the installer:

```powershell
npm run dist:win
```

The build needs internet once to fetch the pinned OCR model files and restore the .NET helper build. It then generates local Tailwind CSS, verifies the model checksums, initializes each Tesseract model from disk, launches hidden Chromium/Electron checks for PDF rendering, local OCR, and storage persistence, and repeats those checks against the packaged Windows application with external HTTP(S) requests blocked. It finally creates `dist/Otzar-Seforim-Setup-1.3.0.exe`. The installed app itself does not need internet.

GitHub Actions builds a test installer on pushes to the `windows-desktop-app` branch. A version tag such as `v1.3.0` publishes a GitHub Release containing the installer and update metadata. In the installed app, choose **Help → Check for Updates**; it checks GitHub Releases, downloads a newer version, and offers to restart and install it. Update checks need internet, but the installed reader and OCR remain fully offline.

### Display quality

PDF pages are rendered to high-density canvases with an adaptive pixel budget to keep text and fine print sharp without allowing very large pages to exhaust memory. Annotated PDF export uses lossless PNG image data instead of JPEG compression. The source PDF's scan resolution still sets the ultimate detail available: software cannot restore detail that is absent from a low-resolution scan.

### Data and backups

PDFs, recent books, notes, bookmarks, highlights, preferences, and indexed text are stored in the Windows user-data profile. They are not synchronized between computers. Export Study Data creates a JSON backup of study metadata; it does not include the PDF files themselves. Keep original PDFs separately.

## Browser/PWA version

The browser version remains available at [dakulefsky.github.io/PDF](https://dakulefsky.github.io/PDF/). It remains a separate web/PWA build and continues to use its browser-hosted dependencies and online OCR model sources.

The OneOCR adapter is adapted from `bridge-min/Ocr.cs` in [YairDaniel11/otzaria-system-tools](https://github.com/YairDaniel11/otzaria-system-tools), under PolyForm Noncommercial 1.0.0. It uses the OneOCR runtime files already installed with Windows Snipping Tool; those proprietary runtime files are not bundled. See [third-party notices](THIRD-PARTY-NOTICES.md).

## OCR model credits

- HeOCR P-hist v1.1 historical Hebrew print model: [HeOCR/heocr-p-hist-measured](https://huggingface.co/HeOCR/heocr-p-hist-measured), Apache-2.0
- HeOCR Pointed v1.0 vowelled Hebrew print model: [HeOCR/heocr-pointed-measured](https://huggingface.co/HeOCR/heocr-pointed-measured), Apache-2.0
- Standard Hebrew model: `@tesseract.js-data/heb`
- Rivok Hebrew OCR v2.0: [RivoksLab/tesseract-heb-rivok](https://github.com/RivoksLab/tesseract-heb-rivok), Apache-2.0
- Rashi-script OCR: **DictaRashi**, © Ometz Shmidman, Yonah Taurog, Aryeh Sanders, Shlomo Bluth, Moshe Koppel, Joshua Geudalia, and Avi Shmidman. The model is bundled unchanged from [Dicta-Israel-Center-for-Text-Analysis/dicta_ocr](https://github.com/Dicta-Israel-Center-for-Text-Analysis/dicta_ocr) under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Commercial use requires permission from the model authors.

## Development

The desktop build compiles Tailwind CSS locally and prepares all OCR data before packaging. The browser/PWA deployment remains independent.


## OCR accuracy testing

The Windows build bundles HeOCR P-hist MEASURED v1.1 for old unpointed print, HeOCR Pointed MEASURED v1.0 for pointed print, Rivok 2.0 as a fallback, standard Hebrew, and DictaRashi for Rashi script. The automatic mode first checks for a real PDF text layer. It then inspects actual PDF subject/keyword metadata and embedded font names: a clearly identified Rashi font routes to DictaRashi (or the combined Hebrew/Rashi model when both scripts are present), and reliable evidence of pointed Hebrew routes to HeOCR Pointed. A title containing the word “Rashi” is not treated as proof of Rashi typography. When no reliable type evidence exists, the reader uses the historical Hebrew model, then compares Rivok when the first result looks uncertain. The quality score is a routing heuristic, not a certified accuracy percentage; review OCR output before relying on it.

The OCR render targets 300 DPI where the page size permits, with a 16-megapixel cap to protect memory. Automatic character substitutions that previously changed final Hebrew letters or Latin lookalikes into ו have been removed; the OCR result now preserves recognized letters instead of silently rewriting them.

To compare models on a page with a known correct transcription, put the scan and a UTF-8 reference text on disk and run:

```bash
npm run prepare:offline-assets
npm run benchmark:ocr -- ./samples/page.png ./samples/page.txt
```

The benchmark reports character error rate (CER), word error rate (WER), engine confidence, and runtime, and saves each model's raw output beside the input image. To limit the comparison:

```bash
npm run benchmark:ocr -- ./samples/page.png ./samples/page.txt --models=phist_v2,heb_rivok
```

For a first public installer, open Actions → Build Windows desktop app → Run workflow, select the windows-desktop-app branch, and enable Publish a versioned GitHub Release. A successful release build publishes the installer and latest.yml to GitHub Releases. In the installed app, use Help → Check for Updates; future releases can then be downloaded and installed in-app. Update checks require internet; reading and OCR remain offline.


The OCR workflow now performs a conservative page-layout pass before recognition: when a clear central gutter and substantial text on both sides are detected, it recognizes the right column and then the left column separately, instead of asking Tesseract to interleave both columns. Selected-area OCR is not split. Ambiguous or single-column pages continue through the normal full-page layout mode. This follows the same layout-first principle used by the Otzaria PDF+OCR viewer, implemented independently in this app.
