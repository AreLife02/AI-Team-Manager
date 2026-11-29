import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("teamApi", {
  providers: {
    list: () => ipcRenderer.invoke("providers:list"),
    refresh: (id?: string) => ipcRenderer.invoke("providers:refresh", id),
    setKey: (id: string, key: string) => ipcRenderer.invoke("providers:setKey", id, key),
    clearKey: (id: string) => ipcRenderer.invoke("providers:clearKey", id),
    setModel: (id: string, model: string) => ipcRenderer.invoke("providers:setModel", id, model),
    generate: (req: { provider: string; prompt: string; system?: string; model?: string }) =>
      ipcRenderer.invoke("providers:generate", req),
    encryptionAvailable: () => ipcRenderer.invoke("providers:encryptionAvailable")
  },
  openExternal: (url: string) => ipcRenderer.invoke("external:open", url)
});
