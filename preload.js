const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lexis', {
  init: () => ipcRenderer.invoke('app:init'),
  activate: (key) => ipcRenderer.invoke('license:activate', key),
  saveProgress: (progress) => ipcRenderer.invoke('progress:save', progress),
  getUpdate: () => ipcRenderer.invoke('update:get'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => ipcRenderer.on('update:state', (_event, state) => cb(state))
});
