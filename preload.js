const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  version: process.versions.electron,
  onOpenProject(callback) {
    ipcRenderer.on('open-sbb-project', (_event, name, bytes, filePath) => callback(name, bytes, filePath));
    ipcRenderer.on('open-sbb-error', (_event, name) => callback(null, null, null, name));
  },
  requestAppClose() { ipcRenderer.send('request-app-close'); },
  onAppCloseRequested(callback) { ipcRenderer.on('app-close-requested', () => callback()); },
  // Avisa a Electron de que el HTML recibió la petición de cierre y mostrará su propio diálogo.
  ackAppClose() { ipcRenderer.send('app-close-ack'); },
  respondAppClose(allowClose) { ipcRenderer.send('app-close-response', allowClose === true); },
  setSaveTarget(filePath) { ipcRenderer.send('set-sbb-save-target', filePath || null); },
  // Carpeta y nombre sugeridos para el diálogo "¿Guardar los cambios?".
  getSaveInfo() { return ipcRenderer.invoke('get-save-info'); },
  chooseSaveFolder(startDir) { return ipcRenderer.invoke('choose-save-folder', startDir || null); },
  // opts (opcional): { silent, dir, chooseLocation }
  saveProject(name, bytes, opts) { return ipcRenderer.invoke('save-sbb-project', name, bytes, opts || {}); },
});
