# Otzar Seforim (אוצר הספרים)

A PDF reader for studying Seforim that runs in a browser. The app is served from [`index.html`](index.html); the Pages workflow stamps each deployment with its commit ID and packages the static files.

## Run it

The live app is [dakulefsky.github.io/PDF](https://dakulefsky.github.io/PDF/). Open it in a modern browser and choose **Open a Sefer (PDF)**. On the welcome screen, choose **Download Windows App** to get the current Windows package. In Settings, use **Check for Updates** for a manual update check; published browser builds also check automatically and offer a safe reload. The app can also accept multiple PDFs, but it opens the first selected file immediately and adds the others to Recents.

## Features

- Daf navigation, one or two page spreads, zoom, and reading preferences
- Bookmarks, highlights, and Ha'aros (study notes)
- Manual Hebrew OCR for reading/copying; book search covers embedded PDF metadata, table-of-contents entries, and non-default page labels (not scanned page text or OCR)
- Export and print annotated pages
- Study data export/import for bookmarks, highlights, notes, and per book reading metadata

## Storage and offline use

PDFs, recent books, notes, bookmarks, highlights, and metadata search records are kept in browser storage for the site. They are not synchronized between browsers or computers. Clearing the browser's site data can remove them.

The Pages build bundles the reader's runtime locally: Tailwind, PDF.js and its worker, PDF-Lib, Tesseract.js and its worker, all four Tesseract WASM variants, Phosphor icon fonts, and the Hebrew OCR models. The Rivok old-print Hebrew model, standard Hebrew model, and Rashi model are included in the deployment. The service worker precaches the generated vendor asset manifest and all OCR models during installation.

**Offline use requires one successful online installation/update first.** After the service worker has finished installing and caching the assets, the reader and its OCR engines can run without a network connection. Keep the site's storage intact; clearing browser data removes the offline cache. This is still the browser/PWA build, not yet a self-contained Windows installer.

## Updates

GitHub Pages publishes the `main` branch. The Pages workflow builds each commit with its commit ID and deploys it automatically. An installed app checks for a newer published version on launch, when it returns to the foreground, and every five minutes while open. It shows a **Reload to update** button so a new version won't interrupt an active study session. Merge or push changes to `main` to publish them; edits on other branches do not change the live app.

**Export Study Data** creates a JSON file containing study metadata. It does not include PDF files or the metadata search index. Older OCR/full-text search records are cleared automatically when the updated app opens. Keep the original PDFs separately and re-open/re-index them in the same browser after restoring study data.

## Development and verification

Edit `index.html` and reload the served page. `scripts/prepare-pages.sh` builds the same static artifact used for GitHub Pages. `scripts/verify-offline-bundle.py _site` checks that every runtime script, stylesheet, font, OCR model, and worker dependency is present locally and included in the service-worker cache manifest. The `Verify offline runtime and Hebrew OCR` GitHub Actions workflow runs that build, then launches the published artifact in Chromium, checks that PDF.js, PDF-Lib, Tesseract.js, the local WASM core, and the bundled Hebrew model recognize a synthetic Hebrew sample, verifies two-column gutter detection, confirms the search index contains PDF metadata but no page text or OCR output, disables the network, reloads from the service-worker cache, and recognizes the Hebrew sample again.

That browser smoke test is an integration check, not a seforim accuracy benchmark. Real scanned pages—especially two-column 1970s print such as Igros Moshe—still need comparison against a known-good transcription before OCR quality can be signed off.
