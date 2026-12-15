'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const LISTEN_CHANNELS = new Set([
  'window:focus',
  'boss:changed',
  'tray:show',
  'bookshelf:changed',
  'bookshelf:stale',
  'debug:panel',
]);

const listeners = new Map();

function subscribe(channel, handler) {
  if (!LISTEN_CHANNELS.has(channel)) return () => {};
  const wrapped = (_event, payload) => handler(payload);
  const existing = listeners.get(channel);
  if (existing) {
    ipcRenderer.removeListener(channel, existing);
  }
  listeners.set(channel, wrapped);
  ipcRenderer.on(channel, wrapped);
  return () => {
    if (listeners.get(channel) === wrapped) {
      ipcRenderer.removeListener(channel, wrapped);
      listeners.delete(channel);
    }
  };
}

contextBridge.exposeInMainWorld('readerApi', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),

  listBookshelf: () => ipcRenderer.invoke('bookshelf:list'),
  openBook: (bookPath) => ipcRenderer.invoke('book:open', bookPath),
  importDialog: () => ipcRenderer.invoke('book:import-dialog'),
  removeBook: (bookPath) => ipcRenderer.invoke('book:remove', bookPath),
  saveProgress: (payload) => ipcRenderer.invoke('bookshelf:progress', payload),

  getBounds: () => ipcRenderer.invoke('window:bounds'),
  moveTo: (delta) => ipcRenderer.invoke('window:move-to', delta),
  setBounds: (bounds) => ipcRenderer.invoke('window:set-bounds', bounds),
  openControlPanel: () => ipcRenderer.invoke('window:control-panel-open'),
  closeControlPanel: () => ipcRenderer.invoke('window:control-panel-close'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  locateReader: () => ipcRenderer.invoke('window:locate'),
  toggleBossKey: () => ipcRenderer.invoke('window:boss-toggle'),
  focusWindow: () => ipcRenderer.invoke('window:focus'),

  pickFont: () => ipcRenderer.invoke('font:pick'),
  checkLatestVersion: () => ipcRenderer.invoke('about:check-latest'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  getPaths: () => ipcRenderer.invoke('app:paths'),

  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },

  on: subscribe,
});
