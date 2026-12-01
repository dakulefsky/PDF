# Otzar Seforim (אוצר הספרים)

A PDF study reader for Seforim, available as both a browser/PWA and a standalone Windows desktop application. The reader itself remains in [index.html](index.html); the Windows app wraps it in Electron with native file-opening support.

## Windows desktop app

The repository now includes an Electron desktop shell. It opens in its own Windows window, has a native **File → Open Sefer** command (Ctrl+O), accepts PDFs opened from Windows Explorer when associated with the app, and stores its IndexedDB/localStorage study data in the app's Windows user-data profile.

To run from source on Windows:

```powershell
npm install
npm start
```

To build the Windows installer:

```powershell
npm run dist:win
```

The installer is written to `dist/Otzar-Seforim-Setup-1.0.0.exe`. GitHub Actions also builds the installer on pushes to the `windows-desktop-app` branch; download it from that workflow's Artifacts section.

The desktop shell is a real installed application, not a browser shortcut. The current reader still loads some UI libraries, fonts, and OCR language data from CDNs, so an internet connection is needed for those dependencies unless they have already been cached.

## Browser/PWA version

The live browser app is [dakulefsky.github.io/PDF](https://dakulefsky.github.io/PDF/). Open it in a modern browser and choose **Open a Sefer (PDF)**. Use **Install App** in the toolbar, or the browser's Add to Home Screen command on mobile. The app can also accept multiple PDFs, but it opens the first selected file immediately and adds the others to Recents.

## Features

- Daf navigation, one or two page spreads, zoom, and reading preferences
- Bookmarks, highlights, and Ha'aros (study notes)
- Hebrew OCR and an indexed text search for opened books
- Export and print annotated pages
- Study data export/import for bookmarks, highlights, notes, and per book reading metadata

## Storage and internet access

PDFs, recent books, notes, bookmarks, highlights, and indexed text are kept in browser storage for the site. They are not synchronized between browsers or computers. Clearing the browser's site data can remove them.

The app downloads PDF.js, PDF-Lib, Tesseract.js, icons, and fonts from third party CDNs. Tesseract language data and some OCR engines are also fetched when needed. The app therefore needs an internet connection to load these dependencies or download OCR data. The service worker keeps an app shell available for offline launch, but opening PDFs and OCR still depends on the required libraries/models being available in the browser cache.

## Updates

GitHub Pages publishes the `main` branch. The Pages workflow builds each commit with its commit ID and deploys it automatically. An installed app checks for a newer published version on launch, when it returns to the foreground, and every five minutes while open. It shows a **Reload to update** button so a new version won't interrupt an active study session. Merge or push changes to `main` to publish them; edits on other branches do not change the live app.

**Export Study Data** creates a JSON file containing study metadata. It does not include PDF files or the OCR search index. Keep the original PDFs separately and re-open/re-index them in the same browser after restoring study data.

## Development

Edit `index.html` and reload the served page. The application has no package manager or automated test setup at this time.
