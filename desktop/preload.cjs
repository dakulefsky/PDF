const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  onOpenPdf(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:open-pdf', (_event, file) => callback(file));
    ipcRenderer.send('desktop:reader-ready');
  },
  windowsOcr(pngBytes) {
    return ipcRenderer.invoke('desktop:windows-ocr', pngBytes);
  },
  saveFile(filename, bytes) {
    return ipcRenderer.invoke('desktop:save-file', { filename, bytes });
  }
});
