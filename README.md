# Otzar Seforim (אוצר הספרים)

A PDF reader for studying Seforim that runs in a browser. The app is served from [`index.html`](index.html); the Pages workflow stamps each deployment with its commit ID and packages the static files.

## Run it

The live app is [dakulefsky.github.io/PDF](https://dakulefsky.github.io/PDF/). Open it in a modern browser and choose **Open a Sefer (PDF)**. Use **Install App** in the toolbar, or the browser's Add to Home Screen command on mobile. The app can also accept multiple PDFs, but it opens the first selected file immediately and adds the others to Recents.

## Features

- Daf navigation, one or two page spreads, zoom, and reading preferences
- Bookmarks, highlights, and Ha'aros (study notes)
- Hebrew OCR and an indexed text search for opened books
- Export and print annotated pages
- Study data export/import for bookmarks, highlights, notes, and per book reading metadata

## Storage and internet access

PDFs, recent books, notes, bookmarks, highlights, and indexed text are kept in browser storage for the site. They are not synchronized between browsers or computers. Clearing the browser's site data can remove them.

The Rivok old-print Hebrew OCR model (`heb_rivok.traineddata`) is included in every published app deployment and pre-cached by the service worker, so the specialized Hebrew model itself does not need to be downloaded at OCR time. Its Apache-2.0 license and notice are included beside the model in `tessdata/`. The app still loads PDF.js, PDF-Lib, Tesseract.js, icons, and fonts from third-party CDNs; those libraries must first be loaded and cached while online. After that first successful online load, the app shell and Rivok model are available offline. This is not yet a fully self-contained Windows installer.

## Updates

GitHub Pages publishes the `main` branch. The Pages workflow builds each commit with its commit ID and deploys it automatically. An installed app checks for a newer published version on launch, when it returns to the foreground, and every five minutes while open. It shows a **Reload to update** button so a new version won't interrupt an active study session. Merge or push changes to `main` to publish them; edits on other branches do not change the live app.

**Export Study Data** creates a JSON file containing study metadata. It does not include PDF files or the OCR search index. Keep the original PDFs separately and re-open/re-index them in the same browser after restoring study data.

## Development

Edit `index.html` and reload the served page. The application has no package manager or automated test setup at this time.
