# Otzar Seforim (אוצר הספרים)

A PDF reader for studying Seforim that runs in a browser. The app is currently a single static page in [`index.html`](index.html); there is no build step.

## Run it

Serve the repository with any static web server, or publish it with GitHub Pages. Open the site in a modern browser and choose **Open a Sefer (PDF)**. The app can also accept multiple PDFs, but it opens the first selected file immediately and adds the others to Recents.

## Features

- Daf navigation, one or two page spreads, zoom, and reading preferences
- Bookmarks, highlights, and Ha'aros (study notes)
- Hebrew OCR and an indexed text search for opened books
- Export and print annotated pages
- Study data export/import for bookmarks, highlights, notes, and per book reading metadata

## Storage and internet access

PDFs, recent books, notes, bookmarks, highlights, and indexed text are kept in browser storage for the site. They are not synchronized between browsers or computers. Clearing the browser's site data can remove them.

The app downloads PDF.js, PDF-Lib, Tesseract.js, icons, and fonts from third party CDNs. Tesseract language data and some OCR engines are also fetched when needed. The app therefore needs an internet connection to load these dependencies or download OCR data. Once the page and required assets are available, previously saved PDFs and indexed text can be used locally; offline use has not been verified across browsers.

**Export Study Data** creates a JSON file containing study metadata. It does not include PDF files or the OCR search index. Keep the original PDFs separately and re-open/re-index them in the same browser after restoring study data.

## Development

Edit `index.html` and reload the served page. The application has no package manager or automated test setup at this time.
