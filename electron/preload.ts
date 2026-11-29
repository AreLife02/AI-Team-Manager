import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("teamApi", {
  ollamaStatus: () => ipcRenderer.invoke("ollama:status"),
  ollamaGenerate: (prompt: string, model: string) =>
    ipcRenderer.invoke("ollama:generate", prompt, model),
  openExternal: (url: string) => ipcRenderer.invoke("external:open", url)
});