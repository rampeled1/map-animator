const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mapAnimatorDesktop', {
  getAppInfo: () => ipcRenderer.invoke('desktop:getAppInfo'),
  openExternal: (url) => ipcRenderer.invoke('desktop:openExternal', url),
  showOpenDialog: (options) => ipcRenderer.invoke('desktop:showOpenDialog', options),
  showSaveDialog: (options) => ipcRenderer.invoke('desktop:showSaveDialog', options),
  setExportActive: (active) => ipcRenderer.invoke('desktop:setExportActive', active),
});
