const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');

function versionAtLeast(actual, minimum) {
  const parse = value => value.split('.').map(part => Number(part));
  const a = parse(actual);
  const b = parse(minimum);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const left = a[i] || 0;
    const right = b[i] || 0;
    if (left !== right) return left > right;
  }
  return true;
}

async function main() {
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  const reader = await fs.readFile(path.join(root, 'reader-app.mjs'), 'utf8');
  const mainProcess = await fs.readFile(path.join(root, 'desktop', 'main.cjs'), 'utf8');
  const desktopIndex = await fs.readFile(path.join(root, 'desktop', 'index.html'), 'utf8');

  const installedVersion = pkg.dependencies?.['pdfjs-dist'];
  assert.ok(installedVersion && !installedVersion.startsWith('^') && !installedVersion.startsWith('~'),
    'PDF.js must be pinned to an exact version.');
  assert.ok(versionAtLeast(installedVersion, '6.2.108'),
    `PDF.js ${installedVersion} is below the security floor 6.2.108 (CVE-2026-16633).`);
  assert.ok(reader.includes(`const pdfjsVersion = '${installedVersion}'`),
    'Browser runtime PDF.js version must match the pinned desktop dependency.');
  assert.equal(reader.split('isEvalSupported: false').length - 1, 2,
    'Both primary and split-view PDF loading paths must disable eval support (CVE-2024-4367).');
  assert.ok(reader.includes('scriptingManager: null'),
    'PDF.js scripting manager must remain disabled for the continuous viewer (CVE-2026-16633).');
  assert.ok(!reader.includes('enableScripting: true'), 'Do not enable PDF scripting.');
  assert.ok(mainProcess.includes("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:"),
    'Desktop CSP must permit WebAssembly compilation without permitting JavaScript eval.');
  assert.ok(!mainProcess.includes("'unsafe-eval'"),
    'Desktop CSP must not permit unsafe-eval.');
  assert.ok(desktopIndex.includes('reader-app.mjs'),
    'The audited reader module must be loaded by the application.');

  console.log(`PDF.js security checks passed: pinned ${installedVersion}; patched CVE-2024-4367 and CVE-2026-16633 floors; eval and PDF scripting disabled.`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
