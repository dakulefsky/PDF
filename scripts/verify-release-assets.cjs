const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createReadStream } = require('node:fs');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');

async function main() {
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  const metadataPath = path.join(dist, 'latest.yml');
  const metadata = await fs.readFile(metadataPath, 'utf8');

  const version = metadata.match(/^version:\s*(.+)$/m)?.[1]?.trim();
  assert.equal(version, pkg.version, 'latest.yml must describe the exact packaged app version');

  const installerNames = (await fs.readdir(dist)).filter(name => /^Otzar-Seforim-Setup-.*\.exe$/i.test(name));
  assert.equal(installerNames.length, 1, 'exactly one versioned Windows installer must be present');
  const installerName = installerNames[0];
  assert.equal(metadata.match(/^path:\s*(.+)$/m)?.[1]?.trim(), installerName, 'latest.yml must point to the generated Windows installer');
  assert.equal(metadata.match(/^\s*- url:\s*(.+)$/m)?.[1]?.trim(), installerName, 'latest.yml files must identify the same installer');

  const fileSha = metadata.match(/^\s+sha512:\s*(\S+)$/m)?.[1];
  assert.ok(fileSha && fileSha.length > 40, 'latest.yml must contain a SHA-512 integrity hash');

  const installerPath = path.join(dist, installerName);
  const installerStat = await fs.stat(installerPath);
  assert.ok(installerStat.size > 1024 * 1024, 'Windows installer appears unexpectedly small');
  assert.equal(Number(metadata.match(/^\s+size:\s*(\d+)$/m)?.[1]), installerStat.size);
  const hash = crypto.createHash('sha512');
  for await (const bytes of createReadStream(installerPath)) hash.update(bytes);
  assert.equal(hash.digest('base64'), fileSha, 'the installer must match the published SHA-512');
  assert.equal(metadata.match(/^sha512:\s*(\S+)$/m)?.[1], fileSha);

  const blockmapPath = path.join(dist, installerName + '.blockmap');
  const blockmapStat = await fs.stat(blockmapPath);
  assert.ok(blockmapStat.size > 0, 'installer blockmap must exist for differential updates');

  console.log(`Updater assets verified for v${pkg.version}: ${installerName}, latest.yml, and blockmap.`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
