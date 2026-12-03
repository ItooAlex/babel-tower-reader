const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('ai:event', (_e, payload) => {
  for (const cb of listeners) {
    try {
      cb(payload);
    } catch {
      /* ignore */
    }
  }
});

contextBridge.exposeInMainWorld('babel', {
  isElectron: true,
  platform: process.platform,
  version: process.env.npm_package_version || '1.1.0',
  aiRequest: (req) => ipcRenderer.invoke('ai:request', req),
  aiStreamStart: (req) => ipcRenderer.invoke('ai:stream:start', req),
  aiAbort: (id) => ipcRenderer.invoke('ai:abort', id),
  onAiEvent: (cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  syncConfigure: (cfg) => ipcRenderer.invoke('sync:configure', cfg),
  syncRequest: (req) => ipcRenderer.invoke('sync:request', req),
  openFiles: () => ipcRenderer.invoke('app:openFiles'),
  saveFile: (opts) => ipcRenderer.invoke('app:saveFile', opts),
  pickFolder: () => ipcRenderer.invoke('app:pickFolder'),
  writeFileTo: (p, data, encoding) => ipcRenderer.invoke('app:writeFileTo', p, data, encoding),
  readFileFrom: (p) => ipcRenderer.invoke('app:readFileFrom', p),
  listDir: (p) => ipcRenderer.invoke('app:listDir', p),
  secretSet: (key, value) => ipcRenderer.invoke('secret:set', key, value),
  secretHas: (key) => ipcRenderer.invoke('secret:has', key),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  setTheme: (dark) => ipcRenderer.invoke('app:setTheme', dark),
  toggleFullscreen: () => ipcRenderer.invoke('app:toggleFullscreen'),
});
