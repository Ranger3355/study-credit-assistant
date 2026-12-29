const { contextBridge, ipcRenderer } = require('electron')
const bridge = { save: (data) => ipcRenderer.sendSync('save', data) }
bridge.watchReader = (fn) => {
  const callback = () => fn()
  ipcRenderer.on('readerChanged', callback)
  return () => ipcRenderer.removeListener('readerChanged', callback)
}
for (const key of [
  'load',
  'probe',
  'reader',
  'ocr',
  'startup',
  'link',
  'store',
  'read',
  'exportFile',
  'folder',
  'backup',
  'inspect',
  'restore',
  'generate',
  'cancel',
  'copy',
  'printDocument',
  'diagnostics',
  'nativeTheme',
])
  bridge[key] = (...args) => ipcRenderer.invoke(key, ...args)
contextBridge.exposeInMainWorld('desktop', bridge)
