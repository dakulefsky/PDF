const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');

async function main() {
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  const main = await fs.readFile(path.join(root, 'desktop', 'main.cjs'), 'utf8');
  const workflow = await fs.readFile(path.join(root, '.github', 'workflows', 'build-windows.yml'), 'utf8');
  const updaterMetadata = await fs.readFile(path.join(root, 'desktop', 'app-update.yml'), 'utf8');

  assert.ok(pkg.dependencies && pkg.dependencies['electron-updater'], 'electron-updater must be a production dependency');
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
  assert.match(main, /return \{ status: 'up-to-date'/);
  assert.match(main, /return \{ status: 'error' \}/);
  assert.doesNotMatch(main, /dialog\.showErrorBox\('Update check failed'/);
  assert.match(main, /autoUpdater\.checkForUpdates/);
  assert.match(main, /error\?\.code === 'EADDRINUSE'/, 'startup errors must distinguish port conflicts from other failures');
  assert.match(main, /autoUpdater\.quitAndInstall/);
  assert.match(main, /update-downloaded/);
  assert.match(workflow, /publish_release/);
  assert.match(workflow, /--publish always/);
  assert.match(workflow, /GH_TOKEN:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/);

  console.log('GitHub updater configuration checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
