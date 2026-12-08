const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { version } = require('../package.json');

const [executable] = process.argv.slice(2);
const debugAddress = 'http://127.0.0.1:49291';

async function getReaderTarget() {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(debugAddress + '/json/list', { signal: AbortSignal.timeout(2000) });
      const targets = await response.json();
      const reader = targets.find(target => target.url.endsWith('/desktop/index.html'));
      if (reader) return reader.webSocketDebuggerUrl;
    } catch {
      // The debugger can start before the reader is ready.
    }
    await delay(500);
  }
  throw new Error('The installed reader did not open a debuggable renderer');
}

async function checkInstalledReader(target) {
  const socket = new WebSocket(target);
  const deadline = AbortSignal.timeout(90000);
  try {
    return await new Promise((resolve, reject) => {
      socket.addEventListener('error', () => reject(new Error('Lost the installed reader debugger')));
      deadline.addEventListener('abort', () => reject(new Error('Timed out checking for the published update')));
      socket.addEventListener('open', () => {
        socket.send(JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: {
            expression: `(async () => {
              let result;
              for (let attempt = 0; attempt < 25; attempt++) {
                result = await window.desktopAPI?.checkForUpdates();
                if (result?.status === 'available') return result;
                await new Promise(resolve => setTimeout(resolve, 2000));
              }
              return result;
            })()`,
            awaitPromise: true,
            returnByValue: true
          }
        }));
      });
      socket.addEventListener('message', event => {
        const response = JSON.parse(event.data);
        if (response.id !== 1) return;
        if (response.error || response.result?.exceptionDetails) {
          reject(new Error(JSON.stringify(response.error || response.result.exceptionDetails)));
        } else {
          resolve(response.result?.result?.value);
        }
      });
    });
  } finally {
    socket.close();
  }
}

async function main() {
  assert.equal(process.platform, 'win32');
  assert.ok(executable, 'Provide the previously installed application executable');
  const app = spawn(executable, ['--remote-debugging-port=49291', '--remote-debugging-address=127.0.0.1'], { stdio: 'ignore' });
  try {
    const result = await Promise.race([
      getReaderTarget().then(checkInstalledReader),
      new Promise((_, reject) => {
        app.once('error', reject);
        app.once('exit', code => reject(new Error('The installed reader exited with code ' + code)));
      })
    ]);
    assert.deepEqual(result, { status: 'available', version });
    console.log('The previously installed Windows reader detected v' + version + ' through its GitHub updater.');
  } finally {
    app.kill();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
