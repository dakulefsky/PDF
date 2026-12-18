const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');

async function main() {
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  const main = await fs.readFile(path.join(root, 'desktop', 'main.cjs'), 'utf8');
  const workflow = await fs.readFile(path.join(root, '.github', 'workflows', 'build-windows.yml'), 'utf8');
  const updaterWorkflow = await fs.readFile(path.join(root, '.github/workflows/verify-live-update.yml'), 'utf8');
  const updaterMetadata = await fs.readFile(path.join(root, 'desktop', 'app-update.yml'), 'utf8');

  assert.ok(pkg.dependencies && pkg.dependencies['electron-updater'], 'electron-updater must be a production dependency');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  const [major, minor, patch] = pkg.version.split('.').map(Number);
  assert.ok(major > 1 || (major === 1 && (minor > 3 || (minor === 3 && patch > 5))),
    'release version must be newer than the 1.3.5 upgrade baseline');
  assert.equal(pkg.build?.publish?.[0]?.provider, 'github', 'electron-builder must publish to GitHub Releases');
  assert.equal(pkg.build?.publish?.[0]?.owner, 'dakulefsky');
  assert.equal(pkg.build?.publish?.[0]?.repo, 'PDF');
  assert.ok(pkg.build?.extraResources?.some(item => item.from === 'desktop/app-update.yml' && item.to === 'app-update.yml'), 'app-update.yml must be copied into the packaged resources directory');
  for (const expected of ['provider: github', 'owner: dakulefsky', 'repo: PDF', 'releaseType: release']) {
    assert.ok(updaterMetadata.includes(expected), 'packaged updater metadata missing: ' + expected);
  }
  assert.match(main, /autoUpdater\.checkForUpdates/);
  assert.match(main, /Menu\.setApplicationMenu\(null\)/, 'Windows native File/Edit/View/Help menu must not appear');
  assert.doesNotMatch(main, /Menu\.buildFromTemplate/);
  assert.match(main, /ipcMain\.handle\('desktop:check-for-updates'/);
  assert.match(main, /status: 'up-to-date'/);
  assert.match(main, /return \{ status: 'error' \}/);
  assert.doesNotMatch(main, /dialog\.showErrorBox\('Update check failed'/);
  assert.match(main, /autoUpdater\.checkForUpdates/);
  assert.doesNotMatch(main, /process\.env\.(?:GH_TOKEN|GITHUB_TOKEN)/, 'installed app must not depend on a developer-only GitHub token');
  assert.match(main, /error\?\.code === 'EADDRINUSE'/, 'startup errors must distinguish port conflicts from other failures');
  assert.match(main, /autoUpdater\.quitAndInstall/);
  assert.match(main, /autoUpdater\.autoDownload = false/);
  assert.match(main, /autoUpdater\.autoInstallOnAppQuit = false/);
  assert.doesNotMatch(main, /setTimeout\([^;]+checkForAppUpdates/);
  assert.match(main, /update-downloaded/);
  assert.match(workflow, /publish_release/);
  assert.match(workflow, /gh release create/);
  assert.match(updaterWorkflow, /verify-installed-update\.cjs/);
  assert.match(workflow, /GH_TOKEN:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/);
  assert.match(workflow, /node scripts\/verify-release-assets\.cjs/, 'release and test builds must verify updater metadata');
  assert.match(workflow, /dist\/latest\.yml/, 'the downloadable build artifact must include latest.yml');
  assert.match(workflow, /dist\/\*\.blockmap/, 'the downloadable build artifact must include blockmaps');

  console.log('GitHub updater configuration checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
