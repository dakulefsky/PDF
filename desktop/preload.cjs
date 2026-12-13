const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  onOpenPdf(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:open-pdf', (_event, file) => callback(file));
    ipcRenderer.send('desktop:reader-ready');
  },
  saveFile(filename, bytes) {
    return ipcRenderer.invoke('desktop:save-file', { filename, bytes });
  },
  checkForUpdates() {
    return ipcRenderer.invoke('desktop:check-for-updates');
  },
  openSuiteApp(appId) {
    return ipcRenderer.invoke('desktop:open-suite-app',appId);
  },
  openSuiteHome() {
    return ipcRenderer.invoke('desktop:open-suite-home');
  },
  onUpdateStatus(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:update-status', (_event, status) => callback(status));
  }
});
