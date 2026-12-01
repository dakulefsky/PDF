const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  onOpenPdf(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:open-pdf', (_event, file) => callback(file));
  }
});
