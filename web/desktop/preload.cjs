// Bridge between the page and the desktop app, as `window.desktop`. Described in web/frontend/src/api/desktop.ts.
'use strict'

const { contextBridge, ipcRenderer } = require('electron')
const ask = (name) => (...args) => ipcRenderer.invoke(`desktop:${name}`, ...args)
const tell = (name) => (...args) => ipcRenderer.send(`desktop:${name}`, ...args)

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  ready: ask('ready'),
  state: tell('state'),
  pick: ask('pick'),
  read: ask('read'),
  write: ask('write'),
  writeBeside: ask('write-beside'),
  onOpen: (cb) => void ipcRenderer.on('desktop:open', (_e, paths) => cb(paths)),
  onUpdate: (cb) => {
    ipcRenderer.on('desktop:update', (_e, news) => cb(news))
    ipcRenderer.send('desktop:want-updates')
  },
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-for-updates').then((r) => r.ok ?? 'failed'),
  restartToUpdate: tell('restart-to-update'),
})
