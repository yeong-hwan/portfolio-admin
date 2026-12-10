const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tabs', {
  select: (i) => ipcRenderer.send('select-tab', i),
  onChanged: (cb) => ipcRenderer.on('tab-changed', (_e, i) => cb(i)),
});
