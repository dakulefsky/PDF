const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  onOpenPdf(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:open-pdf', (_event, file) => callback(file));
    ipcRenderer.send('desktop:reader-ready');
  },
  saveFile(filename, bytes) {
    return ipcRenderer.invoke('desktop:save-file', { filename, bytes });
  }
});
