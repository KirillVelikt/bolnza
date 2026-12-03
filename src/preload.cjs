const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pai', {
  getWorkspace: () => ipcRenderer.invoke('workspace:get'),
  saveHospital: data => ipcRenderer.invoke('hospital:save', data),
  deleteHospital: id => ipcRenderer.invoke('hospital:delete', id),
  saveAsset: data => ipcRenderer.invoke('hospital:asset', data),
  removeAsset: data => ipcRenderer.invoke('hospital:asset:remove', data),
  importFiles: hospitalId => ipcRenderer.invoke('library:import', hospitalId),
  openFile: data => ipcRenderer.invoke('library:open', data),
  removeFile: data => ipcRenderer.invoke('library:remove', data),
  saveSettings: data => ipcRenderer.invoke('settings:save', data),
  exportSite: hospitalId => ipcRenderer.invoke('site:export', hospitalId)
});
