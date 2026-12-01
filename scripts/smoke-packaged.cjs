const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

if (process.platform !== 'win32') {
  throw new Error('The packaged desktop smoke test must run on Windows.');
}

const root = path.resolve(__dirname, '..');
const executable = path.join(root, 'dist', 'win-unpacked', 'Otzar Seforim.exe');
if (!fs.existsSync(executable)) {
  throw new Error(`Packaged application not found: ${executable}`);
}

function runSmokeTest(label, args) {
  process.stdout.write(`Running packaged ${label}...\n`);
  const result = spawnSync(executable, args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true
  });

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.signal || result.status !== 0) {
    throw new Error(`Packaged ${label} failed (status ${result.status ?? 'unknown'}, signal ${result.signal ?? 'none'}).`);
  }
}

runSmokeTest('offline runtime', ['--smoke-test']);
runSmokeTest('persistent storage', ['--smoke-test-persist']);
process.stdout.write('Packaged Windows application smoke tests passed.\n');
