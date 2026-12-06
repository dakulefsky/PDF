const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

if (process.platform !== 'win32') {
  throw new Error('The packaged desktop smoke test must run on Windows.');
}

const root = path.resolve(__dirname, '..');
const unpackedDir = path.join(root, 'dist', 'win-unpacked');
const executable = path.join(unpackedDir, 'Otzar Seforim.exe');
if (!fs.existsSync(executable)) {
  throw new Error(`Packaged application not found: ${executable}`);
}

const updaterConfigPath = path.join(unpackedDir, 'resources', 'app-update.yml');
if (!fs.existsSync(updaterConfigPath)) {
  throw new Error('electron-builder did not generate resources/app-update.yml; in-app GitHub updates would not work.');
}
const updaterConfig = fs.readFileSync(updaterConfigPath, 'utf8');
for (const expected of ['provider: github', 'owner: dakulefsky', 'repo: PDF']) {
  if (!updaterConfig.includes(expected)) {
    throw new Error('Packaged updater metadata is missing ' + expected + '.');
  }
}
process.stdout.write('Packaged GitHub updater metadata verified.\\n');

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

async function testPdfFileAssociation() {
  const { PDFDocument } = require('pdf-lib');
  const tempPdf = path.join(require('node:os').tmpdir(), `Otzar File Open Smoke ${process.pid}.pdf`);
  try {
    const document = await PDFDocument.create();
    document.addPage([240, 320]);
    await fs.promises.writeFile(tempPdf, await document.save());
    runSmokeTest('PDF file-association launch', ['--smoke-test-file-open', tempPdf]);
  } finally {
    await fs.promises.rm(tempPdf, { force: true });
  }
}

testPdfFileAssociation().then(() => {
  process.stdout.write('Packaged Windows application smoke tests passed.\\n');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
