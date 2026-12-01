# Otzar Seforim (אוצר הספרים)

A PDF study reader for Seforim, available as a browser/PWA and as a standalone Windows desktop application. The Windows edition is built as an offline-first desktop app: the reader, PDF engines, styling, fonts, icons, OCR runtime, and standard Hebrew OCR model are packaged with the installer.

## Windows desktop app

The Windows app opens in its own window, has a native **File → Open Sefer** command (Ctrl+O), accepts PDFs opened from Windows Explorer, and stores notes, bookmarks, highlights, preferences, and reading data in the Windows user-data profile.

### Offline support

After installation, the desktop reader does not need an internet connection to launch or use its core features. It bundles:
- PDF.js and its local worker for viewing and rendering PDFs
- PDF-Lib for PDF-related tools
- Tailwind-generated interface CSS, Phosphor icons, and the Hebrew/UI fonts
- Tesseract.js, its WebAssembly engine, and the Hebrew OCR language model

Hebrew OCR's standard bundled model works offline. The optional Rashi-script model is not included in the installer; the desktop app hides that online-only choice. You can still load your own local `.traineddata` file. Windows' native OCR may also be used when the relevant Windows language capability is installed.

The app uses a small loopback-only local asset server so Chromium can load PDF/OCR workers and WASM files from the installed application directory. It does not require a hosted website or remote CDN for its bundled functionality.

### Run/build from source

On Windows with Node.js installed:

```powershell
npm install
npm start
```

Build the installer:

```powershell
npm run dist:win
```

The installer is written to `dist/Otzar-Seforim-Setup-1.1.0.exe`. GitHub Actions also builds the installer on pushes to the `windows-desktop-app` branch; download the Windows installer from that workflow run's Artifacts section.

## Browser/PWA version

The browser version remains available at [dakulefsky.github.io/PDF](https://dakulefsky.github.io/PDF/). It continues to use its browser-hosted dependencies and therefore still needs internet access to load all external libraries and OCR data on a fresh device.

## Features

- Daf navigation, one- or two-page spreads, zoom, and reading preferences
- Bookmarks, highlights, and Ha'aros (study notes)
- Hebrew OCR and indexed text search for opened books
- Export and print annotated pages
- Study data export/import for bookmarks, highlights, notes, and per-book reading metadata
- Native Windows PDF file association and Ctrl+O file opening

## Storage and backups

PDFs, recent books, notes, bookmarks, highlights, and indexed text are kept in the app's local storage profile. They are not synchronized between computers. Export Study Data creates a JSON backup of study metadata; it does not include the PDF files themselves. Keep original PDFs separately.

## Development

The desktop build compiles Tailwind CSS locally before packaging. The browser/PWA build remains independent and is not converted into an Electron app.
