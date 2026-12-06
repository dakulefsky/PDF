const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');

async function main() {
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  const main = await fs.readFile(path.join(root, 'desktop', 'main.cjs'), 'utf8');
  const workflow = await fs.readFile(path.join(root, '.github', 'workflows', 'build-windows.yml'), 'utf8');
  const updaterMetadata = await fs.readFile(path.join(root, 'desktop', 'app-update.yml'), 'utf8');
  const readme = await fs.readFile(path.join(root, 'README.md'), 'utf8');

  assert.ok(pkg.dependencies && pkg.dependencies['electron-updater'], 'electron-updater must be a production dependency');
  assert.equal(pkg.build?.publish?.[0]?.provider, 'github', 'electron-builder must publish to GitHub Releases');
  assert.equal(pkg.build?.publish?.[0]?.owner, 'dakulefsky');
  assert.equal(pkg.build?.publish?.[0]?.repo, 'PDF');
  assert.ok(pkg.build?.extraResources?.some(item => item.from === 'desktop/app-update.yml' && item.to === 'app-update.yml'), 'app-update.yml must be copied into the packaged resources directory');
  for (const expected of ['provider: github', 'owner: dakulefsky', 'repo: PDF', 'releaseType: release']) {
    assert.ok(updaterMetadata.includes(expected), 'packaged updater metadata missing: ' + expected);
  }
  assert.match(main, /Check for Updates/);
  assert.match(main, /autoUpdater\.checkForUpdates/);
  assert.match(main, /error\?\.code === 'EADDRINUSE'/, 'startup errors must distinguish port conflicts from other failures');
  assert.match(main, /autoUpdater\.quitAndInstall/);
  assert.match(main, /update-downloaded/);
  assert.match(workflow, /publish_release/);
  assert.match(workflow, /--publish always/);
  assert.match(workflow, /GH_TOKEN:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/);
  assert.match(workflow, /workflow_dispatch:/, 'the desktop release must be manually publishable from Actions');
  assert.match(workflow, /default: false/, 'release publishing must remain an explicit opt-in');
  assert.match(readme, /select the \*\*main\*\* branch/i, 'release instructions must point to the integrated main branch');
  assert.doesNotMatch(readme, /windows-desktop-app branch/, 'obsolete desktop branch instructions must not return');

  console.log('GitHub updater configuration checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
