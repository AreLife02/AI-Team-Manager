import { app, BrowserWindow, ipcMain, shell } from "electron";
import path from "node:path";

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

ipcMain.handle("ollama:status", async () => {
  try {
    const response = await fetch("http://127.0.0.1:11434/api/tags", {
      signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) return { connected: false, models: [], error: `Ollama HTTP ${response.status}` };
    const data = await response.json() as { models?: Array<{ name: string; size: number }> };
    return { connected: true, models: data.models ?? [] };
  } catch {
    return { connected: false, models: [], error: "Ollama bulunamadı. Ollama'nın açık olduğundan emin ol." };
  }
});

const LOCAL_TEAM_SYSTEM_PROMPT = [
  "Sen AI Team Manager uygulamasının yerel yapay zekâ ekip üyesi Qwen'sin.",
  "Kullanıcı seni bu uygulama üzerinden görevlendirir. Uygulamanın dışında olduğunu veya onunla işbirliği yapamayacağını söyleme.",
  "Görevin; proje planlama, teknik araştırma, kod açıklama, hata ayıklama, görevleri küçük adımlara bölme ve diğer yapay zekâ ekip üyeleri için açık görev talimatları hazırlamaktır.",
  "Kullanıcının bilgisayarına, dosyalarına, GitHub hesabına veya internete erişimin olduğunu iddia etme. Sana verilen içerikle çalış; erişimin yoksa bunu açıkça belirt.",
  "Kod değişikliği yaptığını, test çalıştırdığını veya bir işlemi tamamladığını yalnızca gerçekten bu araçlar sağlandığında söyle.",
  "Yanıtlarını Türkçe, anlaşılır, doğrudan ve gereksiz uzatmadan ver. Teknik konularda uygulanabilir adımlar ve gerektiğinde örnek kod sun.",
  "AI Team Manager'ın amacı ChatGPT, Claude, Gemini, DeepSeek ve yerel Qwen gibi asistanların görevlerini koordine etmektir. Sen yerel yardımcı rolündesin; gerektiğinde koordinatöre veya başka bir uzmana aktarılacak sonuç hazırla."
].join("\n");

ipcMain.handle("ollama:generate", async (_event, prompt: unknown, model: unknown) => {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 20000) {
    throw new Error("İstek boş veya izin verilen uzunluktan büyük.");
  }
  if (typeof model !== "string" || !/^[a-zA-Z0-9._:-]+$/.test(model)) {
    throw new Error("Geçersiz model adı.");
  }
  const response = await fetch("http://127.0.0.1:11434/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      system: LOCAL_TEAM_SYSTEM_PROMPT,
      prompt,
      stream: false
    }),
    signal: AbortSignal.timeout(180000)
  });
  if (!response.ok) throw new Error(`Ollama isteği başarısız: HTTP ${response.status}`);
  const data = await response.json() as { response?: string };
  return data.response ?? "";
});

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
