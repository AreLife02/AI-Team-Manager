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
  qwenAsk: (prompt: string) => ipcRenderer.invoke("qwen:ask", prompt),
  tasks: {
    list: () => ipcRenderer.invoke("tasks:list"),
    create: (input: { project: string; title: string; description: string }) => ipcRenderer.invoke("tasks:create", input),
    start: (id: string) => ipcRenderer.invoke("tasks:start", id),
    cancel: (id: string) => ipcRenderer.invoke("tasks:cancel", id),
    remove: (id: string) => ipcRenderer.invoke("tasks:remove", id),
    onChanged: (callback: (task: unknown) => void) => {
      const handler = (_event: unknown, task: unknown) => callback(task);
      ipcRenderer.on("tasks:changed", handler);
      return () => { ipcRenderer.removeListener("tasks:changed", handler); };
    }
  },
  openExternal: (url: string) => ipcRenderer.invoke("external:open", url)
});
