import { app, BrowserWindow, ipcMain, safeStorage, shell } from "electron";
import path from "node:path";
import { KeyStore } from "./core/keystore";
import { ProviderManager } from "./core/manager";
import { PROVIDERS } from "./core/adapters";
import type { GenerateRequest, ProviderId } from "./core/types";

const isDev = !app.isPackaged;

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: "#10131b",
    title: "AI Team Manager",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (isDev) void window.loadURL("http://localhost:5173");
  else void window.loadFile(path.join(__dirname, "../dist/index.html"));

  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });
}

ipcMain.handle("external:open", async (_event, url: unknown) => {
  if (typeof url !== "string") throw new Error("Geçersiz bağlantı.");
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Yalnızca HTTPS bağlantıları açılabilir.");
  await shell.openExternal(parsed.toString());
});

let manager: ProviderManager;

function providerId(value: unknown): ProviderId {
  const found = PROVIDERS.find(p => p.id === value);
  if (!found) throw new Error("Bilinmeyen sağlayıcı.");
  return found.id;
}

ipcMain.handle("providers:list", () => manager.list());
ipcMain.handle("providers:refresh", (_e, id: unknown) => id === undefined ? manager.refreshAll() : manager.refresh(providerId(id)));
ipcMain.handle("providers:setKey", (_e, id: unknown, key: unknown) => {
  if (typeof key !== "string" || key.length > 500) throw new Error("Geçersiz API anahtarı.");
  return manager.setKey(providerId(id), key);
});
ipcMain.handle("providers:clearKey", (_e, id: unknown) => manager.clearKey(providerId(id)));
ipcMain.handle("providers:setModel", (_e, id: unknown, model: unknown) => {
  if (typeof model !== "string") throw new Error("Geçersiz model.");
  return manager.setModel(providerId(id), model);
});
ipcMain.handle("providers:generate", (_e, req: unknown) => {
  const r = req as Partial<GenerateRequest> | null;
  if (!r || typeof r.prompt !== "string") throw new Error("Geçersiz istek.");
  return manager.generate({
    provider: providerId(r.provider),
    prompt: r.prompt,
    system: typeof r.system === "string" ? r.system : undefined,
    model: typeof r.model === "string" ? r.model : undefined
  });
});
ipcMain.handle("providers:encryptionAvailable", () => safeStorage.isEncryptionAvailable());

app.whenReady().then(() => {
  const store = new KeyStore(path.join(app.getPath("userData"), "provider-keys.json"), {
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    encrypt: plain => safeStorage.encryptString(plain),
    decrypt: data => safeStorage.decryptString(data)
  });
  manager = new ProviderManager(store);
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});