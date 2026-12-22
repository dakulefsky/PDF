// One controller for background and manual update checks. Only availability
// events announce downloads; invoking a check never announces them again.
function createUpdater({ autoUpdater, app, dialog, getWindow }) {
  let checking = false;
  let downloading = null;
  let ready = null;
  let prompting = false;
  let installing = false;

  function send(status) {
    const window = getWindow();
    if (window && !window.isDestroyed()) {
      window.webContents.send('desktop:update-status', status);
    }
  }

  async function promptRestart() {
    const window = getWindow();
    if (!ready || prompting || installing || !window || window.isDestroyed()) return;
    prompting = true;
    try {
      const choice = await dialog.showMessageBox(window, {
        type: 'info',
        title: 'Update ready',
        message: `Otzar Seforim ${ready.version} is ready to install.`,
        detail: 'Restart to update automatically. Your study data and PDFs will be kept.',
        buttons: ['Restart and Update', 'Later'],
        defaultId: 0,
        cancelId: 1
      });
      if (choice.response === 0) {
        installing = true;
        autoUpdater.quitAndInstall(true, true);
      }
    } catch (error) {
      installing = false;
      console.warn('Otzar Seforim update restart:', error?.message || error);
      send({ status: 'error' });
    } finally {
      prompting = false;
    }
  }

  function configure() {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.on('update-available', info => {
      if (downloading || ready || installing) return;
      downloading = info;
      send({ status: 'downloading', version: info.version });
    });
    autoUpdater.on('error', error => {
      console.warn('Otzar Seforim updater:', error?.message || 'unknown update error');
      const notify = Boolean(downloading || installing);
      downloading = null;
      installing = false;
      if (notify) send({ status: 'error' });
    });
    autoUpdater.on('update-downloaded', info => {
      downloading = null;
      if (ready || installing) return;
      ready = info;
      void promptRestart();
    });
  }

  async function check({ manual = false } = {}) {
    if (!app.isPackaged) return { status: 'not-installed' };
    if (ready) {
      if (manual) void promptRestart();
      return { status: 'ready', version: ready.version };
    }
    if (downloading) return { status: 'downloading', version: downloading.version };
    if (checking) return { status: 'checking' };
    checking = true;
    try {
      const result = await autoUpdater.checkForUpdates();
      // electron-updater emits download errors separately; consume the rejected
      // download promise so a background network failure cannot go unhandled.
      result?.downloadPromise?.catch(() => {});
      return result?.isUpdateAvailable
        ? { status: 'available', version: result.updateInfo?.version || '' }
        : { status: 'up-to-date', version: app.getVersion() };
    } catch (error) {
      console.warn('Otzar Seforim update check failed:', error?.message || error);
      return { status: 'error' };
    } finally {
      checking = false;
    }
  }

  return { configure, check };
}

module.exports = { createUpdater };
