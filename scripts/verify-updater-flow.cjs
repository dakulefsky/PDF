const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdater } = require('../desktop/updater.cjs');
const turn = () => new Promise(resolve => setImmediate(resolve));

async function main() {
  const autoUpdater = new EventEmitter();
  const notifications = [];
  const installs = [];
  let checks = 0, dialogs = 0, response = 1;
  const info = { version: '1.3.11' };
  let checkResult = async () => {
    autoUpdater.emit('update-available', info);
    autoUpdater.emit('update-available', info);
    return { isUpdateAvailable: true, updateInfo: info };
  };
  autoUpdater.checkForUpdates = () => { checks++; return checkResult(); };
  autoUpdater.quitAndInstall = (...args) => installs.push(args);
  const updater = createUpdater({
    autoUpdater,
    app: { isPackaged: true, getVersion: () => '1.3.10' },
    dialog: { showMessageBox: async () => { dialogs++; return { response }; } },
    getWindow: () => ({ isDestroyed: () => false, webContents: { send: (channel, status) => {
      assert.equal(channel, 'desktop:update-status');
      notifications.push(status);
    } } })
  });
  updater.configure();
  assert.equal(autoUpdater.autoInstallOnAppQuit, true);
  assert.deepEqual(await updater.check(), { status: 'available', version: info.version });
  assert.deepEqual(await updater.check({ manual: true }), { status: 'downloading', version: info.version });
  assert.deepEqual(notifications, [{ status: 'downloading', version: info.version }]);
  assert.equal(checks, 1);

  // An asynchronous download failure is visible and permits a retry.
  autoUpdater.emit('error', new Error('test network error'));
  assert.equal(notifications.at(-1).status, 'error');
  await updater.check({ manual: true });
  assert.equal(checks, 2);
  assert.equal(notifications.filter(n => n.status === 'downloading').length, 2);

  autoUpdater.emit('update-downloaded', info);
  autoUpdater.emit('update-downloaded', info);
  await turn();
  assert.equal(dialogs, 1);
  assert.equal(installs.length, 0);

  response = 0;
  assert.deepEqual(await updater.check({ manual: true }), { status: 'ready', version: info.version });
  await turn();
  assert.equal(dialogs, 2);
  assert.deepEqual(installs, [[true, true]]);
  await updater.check({ manual: true });
  assert.equal(dialogs, 2);
  assert.equal(checks, 2);

  const other = new EventEmitter();
  other.checkForUpdates = async () => ({ isUpdateAvailable: false });
  const noUpdate = createUpdater({ autoUpdater: other, app: { isPackaged: true, getVersion: () => '1.3.10' }, getWindow: () => null });
  noUpdate.configure();
  assert.deepEqual(await noUpdate.check({ manual: true }), { status: 'up-to-date', version: '1.3.10' });
  console.log('Updater flow checks passed: one download notification, retry, deferred restart, silent install and relaunch flags.');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
