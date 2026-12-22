# Otzar Seforim (אוצר הספרים)

A PDF study reader for Seforim, available as a browser/PWA and as a standalone Windows desktop application.

## Windows desktop app

The Windows edition is a self-contained desktop application. Once installed, its reader and built-in tools work without an internet connection. The installer includes the application runtime, PDF engines and workers, interface CSS, icons, fonts, OCR engine, WebAssembly binaries, and OCR language models.

### Fully offline features

- PDF viewing, Daf navigation, one- and two-page spreads, continuous vertical scrolling, 50–600% zoom, Fit Width/Fit Height, pinch-to-zoom, and pan
- Bookmarks, highlights, pins, Ha'aros (study notes), reading preferences, and recent books
- PDF text-layer extraction and fully bundled local Hebrew, English and mixed Hebrew/English OCR using Tesseract.js and the selected offline language model
- The Contents panel prefers the PDF's own bookmarks, then detects likely Hebrew/English headings from the PDF text layer. Manually recognized OCR can be cached for contents detection only; page text is not indexed for full-text search.
- Standard Hebrew, Rivok old-print Hebrew, Rashi-script, and combined Hebrew/Rashi OCR models
- Annotated PNG and PDF export, printing, and study-data import/export
- Native Windows File → Open Sefer (Ctrl+O), PDF file association, and opening PDFs from Windows Explorer
- Annotated PNG/PDF, Ha'aros Markdown, study-data JSON, and standalone HTML exports use a native Windows Save As dialog

The reader uses Mozilla PDF.js 6.5.438 (not the vulnerable 3.11.174 line), with its matching module worker and local WASM/ICC assets. PDF.js document loading disables its eval-based font path, and the custom viewer is deliberately constructed without a scripting manager, so PDF-provided JavaScript actions are not executed. These settings are covered by the Windows smoke and configuration checks. This includes the upstream fixes for CVE-2024-4367 and CVE-2026-16633.\n\nThe installer packages HeOCR Literature v1.0 for modern unpointed Hebrew book print, HeOCR P-hist v1.1 for historical unpointed Hebrew print, HeOCR Pointed v1.0 for vowelled print (all Apache-2.0, SHA-256 verified), the standard Hebrew model from the pinned `@tesseract.js-data/heb` npm dependency, Rivok Hebrew OCR v2.0 (SHA-256 verified), and DictaRashi for Rashi script (CC BY-NC 4.0). The desktop reader selects one OCR model for a book using reliable PDF metadata, embedded font names, and actual text-layer evidence where available; it keeps that model fixed across the book. Manual model choices are saved per sefer. Low-confidence output is flagged for review instead of silently switching models page by page. Model files are prepared at build time and installed locally; no model download occurs when the desktop app runs. The Windows app uses a local-only Content Security Policy and a loopback asset server, with no runtime CDN fallback.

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

The build needs internet once to fetch the pinned OCR model files and install the build dependencies. It then generates local Tailwind CSS, verifies the model checksums, initializes each Tesseract model from disk, launches hidden Chromium/Electron checks for PDF rendering, local OCR, and storage persistence, and repeats those checks against the packaged Windows application with external HTTP(S) requests blocked. It finally creates `dist/Otzar-Seforim-Setup-<version>.exe`. The installed app itself does not need internet.

GitHub Actions builds a test installer for pull requests and pushes to `main`. In the installed app, use **Tools → Check for Updates**. The app uses GitHub Releases to detect and download updates, then offers to restart and install. Update checks need internet. The installed reader and OCR work offline.

### Offline USB installation

Copy only the versioned `Otzar-Seforim-Setup-<version>.exe` to the USB drive. Run it on the target Windows x64 computer. The installer includes the app and OCR models, and a network connection is only needed for online update checks. The authorized public 1.3.6 release is unsigned, so Windows can show a publisher warning or block the installer under managed policies.

### Signed Windows releases

Configure a verified publisher identity through a Windows signing provider. The workflow supports an existing electron-builder-compatible signing certificate supplied through the repository's `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` Actions secrets. Add credentials through GitHub Settings. For a cloud signing profile or hardware-backed signer, configure the provider in the build workflow and retain the signature checks.

After checking the Windows CI artifact, dispatch **Build Windows desktop app** on `main` with **Publish a versioned GitHub Release** enabled, or push the matching version tag. The release workflow checks installer integrity, a fresh installation, and an upgrade from the public 1.3.5 installer with study metadata preserved. Public publishing requires a trusted Authenticode signature, a timestamp, and the verified publisher identity in the packaged updater configuration.

The proof of Dicta's separate commercial permission is retained privately. The installer includes the required credit in **Settings** and the applicable upstream notices. Before selling a build, verify that customers can install it on a clean Windows computer and that the previous public build can download, install, restart, and retain study data through **Check for Updates**.

### Display quality

PDF pages are rendered to high-density canvases with an adaptive pixel budget to keep text and fine print sharp without allowing very large pages to exhaust memory. Annotated PDF export uses lossless PNG image data instead of JPEG compression. The source PDF's scan resolution still sets the ultimate detail available: software cannot restore detail that is absent from a low-resolution scan.

### Data and backups

PDFs, recent books, notes, bookmarks, highlights, preferences, generated contents, and the small manual OCR cache used for contents detection are stored in the Windows user-data profile. There is no full-text OCR/search index. They are not synchronized between computers. Export Study Data creates a JSON backup of study metadata; it does not include the PDF files themselves. Keep original PDFs separately.

## Browser/PWA version

The browser version remains available at [dakulefsky.github.io/PDF](https://dakulefsky.github.io/PDF/). It remains a separate web/PWA build and continues to use its browser-hosted dependencies and online OCR model sources.

## OCR model credits

- HeOCR P-hist v1.1 historical Hebrew print model: [HeOCR/heocr-p-hist-measured](https://huggingface.co/HeOCR/heocr-p-hist-measured), Apache-2.0
- HeOCR Pointed v1.0 vowelled Hebrew print model: [HeOCR/heocr-pointed-measured](https://huggingface.co/HeOCR/heocr-pointed-measured), Apache-2.0
- Standard Hebrew model: `@tesseract.js-data/heb`
- Standard English model: `@tesseract.js-data/eng` (pinned best-int model; bundled locally)
- Rivok Hebrew OCR v2.0: [RivoksLab/tesseract-heb-rivok](https://github.com/RivoksLab/tesseract-heb-rivok), Apache-2.0
- Rashi-script OCR: **DictaRashi**, © Ometz Shmidman, Yonah Taurog, Aryeh Sanders, Shlomo Bluth, Moshe Koppel, Joshua Geudalia, and Avi Shmidman. The model is bundled unchanged from [Dicta-Israel-Center-for-Text-Analysis/dicta_ocr](https://github.com/Dicta-Israel-Center-for-Text-Analysis/dicta_ocr) under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Dicta granted a separate small-business commercial license for distribution with Otzar Seforim. The application credits Dicta in Settings.

## Development

The desktop build compiles Tailwind CSS locally and prepares all OCR data before packaging. The browser/PWA deployment remains independent.


## OCR accuracy testing

The Windows build uses standard Hebrew OCR as the baseline for ordinary seforim type (the regular, unpointed Hebrew print common in books from around the 1970s). HeOCR P-hist MEASURED v1.1, HeOCR Literature MEASURED v1.0, HeOCR Pointed MEASURED v1.0, Rivok 2.0, and DictaRashi are specialist engines for cases where their typography is actually present. The automatic mode inspects PDF subject/keyword metadata, embedded font names, and actual text-layer evidence: a clearly identified Rashi font routes to DictaRashi (or the combined Hebrew/Rashi model when both scripts are present), and reliable evidence of pointed Hebrew routes to HeOCR Pointed. A title containing the word “Rashi” is not treated as proof of Rashi typography. If the PDF provides no reliable typography evidence, the fallback is standard Hebrew OCR for regular seforim print; it never defaults to DictaRashi. Historical, modern-print, pointed, and Rashi-script models are specialist choices. Manual model choices are saved per sefer, and the selected model remains fixed for that book; low-confidence output is flagged for review rather than triggering a page-by-page model switch. The quality score is a routing heuristic, not a certified accuracy percentage; review OCR output before relying on it. Scanned books with no embedded text cannot yet be reliably classified automatically as modern versus historical; the baseline remains standard Hebrew OCR for ordinary unpointed print; specialist models can be selected when the page's typography warrants them.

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

### Whole-document OCR (Windows)

Choose **Study → OCR entire document…** or open the command from the Copy Text dialog. Select the PDF page range and recognition model (Hebrew, English, mixed Hebrew/English or a specialist Hebrew model), then start the offline scan. Faded scans automatically receive contrast enhancement before recognition, while normal scans retain the model-specific preprocessing. There are no manual OCR contrast settings. **View → Page contrast** adjusts the current book's on-screen appearance only, with an instant slider and Reset contrast. It is remembered per book and does not affect OCR, printing, or exported page artwork. English two-column pages are read left to right; Hebrew and mixed pages retain Hebrew reading order. Export a searchable PDF copy or UTF-8 text with page boundaries. The original PDF is never overwritten. Existing usable text can be reused; Stop finishes the current page and allows saving partial results. The hidden text layer follows recognized line positions; selection within a line is approximate, and recognition quality depends on the scan. No library-wide OCR indexing is performed.

### Precise scrolling

In page mode, the mouse wheel and touchpad scroll normally within the current page. At the top or bottom of an enlarged page, pause briefly and scroll again to turn it; the same gesture's momentum cannot jump ahead. The default Responsive sensitivity accepts a normal wheel notch at the edge after a brief pause. View → Wheel page turns → Careful restores the stronger edge threshold. Up/Down arrows move 40 pixels within the page (or through a continuous document); Left/Right turn pages according to reading direction. Dragging the native scrollbar or grabbing the page in Read mode changes only its scroll position. Continuous Scroll mode remains normal uninterrupted document scrolling. The bottom page scrubber previews a destination and navigates on release.

Highlight density (10–90%) sets opacity for new strokes without affecting existing highlights. Ctrl+Z undoes recent strokes in reverse creation order, even across pages; older highlights without order metadata can be undone on the current page. Normal undo in text-editing fields remains unchanged.

### In-app Windows updates

The reader announces a download once. When the update is ready, choose Restart and Update to install silently and reopen, or Later to continue reading. A normal exit installs a downloaded update without reopening. The standalone installer keeps its normal first-install wizard; updater invocations use silent installation.
