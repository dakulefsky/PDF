# Otzar Seforim (אוצר הספרים)

A PDF study reader for Seforim, available as a browser/PWA and as a standalone Windows desktop application.

## Windows desktop app

The Windows edition is a self-contained desktop application. Once installed, its reader and built-in tools work without an internet connection. The installer includes the application runtime, PDF engines and workers, interface CSS, icons, fonts, OCR engine, WebAssembly binaries, and OCR language models.

### Fully offline features

- PDF viewing, Daf navigation, one- and two-page spreads, zoom, pinch-to-zoom, and pan
- Bookmarks, highlights, pins, Ha'aros (study notes), reading preferences, and recent books
- PDF text-layer extraction and local Hebrew OCR
- Standard Hebrew, Rivok old-print Hebrew, Rashi-script, and combined Hebrew/Rashi OCR models
- Annotated PNG and PDF export, printing, and study-data import/export
- Native Windows File → Open Sefer (Ctrl+O), PDF file association, and opening PDFs from Windows Explorer
- Annotated PNG/PDF, Ha'aros Markdown, study-data JSON, and standalone HTML exports use a native Windows Save As dialog

The installer packages the standard Hebrew model from the pinned `@tesseract.js-data/heb` npm dependency, Rivok Hebrew OCR v2.0 (SHA-256 verified), and the Rashi model used by the browser edition. Model files are prepared at build time and installed locally; no model download occurs when the desktop app runs. The Windows app uses a local-only Content Security Policy and a loopback asset server, with no runtime CDN fallback.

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

The build needs internet once to fetch the pinned OCR model files, then generates local Tailwind CSS, verifies the model checksums, initializes each model from disk, launches hidden Chromium/Electron checks for PDF rendering, local OCR, and storage persistence, and then repeats those checks against the packaged Windows application with external HTTP(S) requests blocked. It finally creates `dist/Otzar-Seforim-Setup-1.2.0.exe`. The installed app itself does not need internet.

GitHub Actions also builds the installer on pushes to the `windows-desktop-app` branch. Download the installer from the workflow run's Artifacts section.

### Display quality

PDF pages are rendered to high-density canvases with an adaptive pixel budget to keep text and fine print sharp without allowing very large pages to exhaust memory. Annotated PDF export uses lossless PNG image data instead of JPEG compression. The source PDF's scan resolution still sets the ultimate detail available: software cannot restore detail that is absent from a low-resolution scan.

### Data and backups

PDFs, recent books, notes, bookmarks, highlights, preferences, and indexed text are stored in the Windows user-data profile. They are not synchronized between computers. Export Study Data creates a JSON backup of study metadata; it does not include the PDF files themselves. Keep original PDFs separately.

## Browser/PWA version

The browser version remains available at [dakulefsky.github.io/PDF](https://dakulefsky.github.io/PDF/). It remains a separate web/PWA build and continues to use its browser-hosted dependencies and online OCR model sources.

## OCR model credits

- Standard Hebrew model: `@tesseract.js-data/heb`
- Rivok Hebrew OCR v2.0: [RivoksLab/tesseract-heb-rivok](https://github.com/RivoksLab/tesseract-heb-rivok), Apache-2.0
- Rashi-script OCR: **DictaRashi**, © Ometz Shmidman, Yonah Taurog, Aryeh Sanders, Shlomo Bluth, Moshe Koppel, Joshua Geudalia, and Avi Shmidman. The model is bundled unchanged from [Dicta-Israel-Center-for-Text-Analysis/dicta_ocr](https://github.com/Dicta-Israel-Center-for-Text-Analysis/dicta_ocr) under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Commercial use requires permission from the model authors.

## Development

The desktop build compiles Tailwind CSS locally and prepares all OCR data before packaging. The browser/PWA deployment remains independent.
