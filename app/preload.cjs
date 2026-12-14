const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('desk',Object.freeze({
 call:(name,body={})=>ipcRenderer.invoke('workspace',name,body)
}))