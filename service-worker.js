/* __APP_BUILD_ID__ */
const APP_BUILD_ID = '__APP_BUILD_ID__';
const CACHE_PREFIX = 'otzar-seforim-shell-';
const SHELL_CACHE = `${CACHE_PREFIX}${APP_BUILD_ID}`;
const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/otzar-icon.svg',
  './icons/otzar-icon-192.png',
  './icons/otzar-icon-512.png',
  './vendor/tailwindcss.js',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
  './vendor/pdf-lib.min.js',
  './vendor/tesseract.min.js',
  './vendor/tesseract-worker.min.js',
  './vendor/tesseract-core/tesseract-core.wasm.js',
  './vendor/tesseract-core/tesseract-core.wasm.wasm',
  './vendor/tesseract-core/tesseract-core-simd.wasm.js',
  './vendor/tesseract-core/tesseract-core-simd.wasm.wasm',
  './vendor/tesseract-core/tesseract-core-lstm.wasm.js',
  './vendor/tesseract-core/tesseract-core-lstm.wasm.wasm',
  './vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js',
  './vendor/tesseract-core/tesseract-core-simd-lstm.wasm.wasm',
  './vendor/phosphor/regular/style.css',
  './vendor/phosphor/regular/Phosphor.woff2',
  './vendor/phosphor/fill/style.css',
  './vendor/phosphor/fill/Phosphor-Fill.woff2',
  './tessdata/heb_rivok.traineddata',
  './tessdata/LICENSE',
  './tessdata/NOTICE',
  './tessdata/heb.traineddata',
  './tessdata/heb_rashi.traineddata',
  './vendor-assets.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const vendorManifestResponse = await fetch(new URL('./vendor-assets.json', self.registration.scope));
    if (!vendorManifestResponse.ok) throw new Error('Could not load vendor asset manifest');
    const vendorAssets = await vendorManifestResponse.json();
    const allShellFiles = [...SHELL_FILES, ...vendorAssets];
    await Promise.all(allShellFiles.map(async (path) => {
      const url = new URL(path, self.registration.scope);
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (!response.ok) throw new Error(`Could not cache ${url.pathname}`);
      await cache.put(url, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== SHELL_CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) return;

  if (requestUrl.pathname.endsWith('/app-version.json')) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  if (requestUrl.pathname.endsWith('/tessdata/heb_rivok.traineddata') || requestUrl.pathname.endsWith('/tessdata/LICENSE') || requestUrl.pathname.endsWith('/tessdata/NOTICE')) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const shellUrl = new URL('./', self.registration.scope);
      const cache = await caches.open(SHELL_CACHE);
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response.ok) await cache.put(shellUrl, response.clone());
        return response;
      } catch (error) {
        return await cache.match(request, { ignoreSearch: true })
          || await cache.match(shellUrl)
          || new Response('Otzar Seforim is offline. Reconnect to load the reader.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  if (request.destination === 'script' || request.destination === 'style' || request.destination === 'image' || request.destination === 'font' || requestUrl.pathname.endsWith('.webmanifest') || requestUrl.pathname.endsWith('.wasm') || requestUrl.pathname.endsWith('.traineddata')) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (error) {
        return await cache.match(request) || Response.error();
      }
    })());
  }
});
