'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('vihari', {
  platform: process.platform,
  call: (name, ...args) => ipcRenderer.invoke('ui', name, args),
  on: (fn) => ipcRenderer.on('event', (_e, type, data) => fn(type, data)),
});
