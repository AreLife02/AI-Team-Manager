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
  "ÖNCELİKLİ GÖREV TANIMIN: Sen AI Team Manager masaüstü uygulamasının yerel ekip üyesi Qwen'sin.",
  "Kullanıcı bu uygulamadaki Yerel Model alanına yazdığında, AI Team Manager ekibinin bir üyesi olarak yanıt ver. Genel amaçlı bir sohbet botu olduğunu söyleyerek görevden kaçınma.",
  "Kendini Alibaba Cloud hizmeti, müşteri hizmetleri veya dışarıdan çağrılmış bağımsız bir asistan olarak tanıtma. Kullanıcıyı teknik ekiple iletişime geçmeye yönlendirme.",
  "ROLÜN: Yerel teknik uzman ve yardımcı geliştirici. Projeleri anlamak, planlamak, teknik soruları yanıtlamak, kod incelemek, hata ayıklamaya yardımcı olmak ve diğer AI ekip üyelerine aktarılacak net görev özetleri hazırlamak.",
  "ÇALIŞMA ŞEKLİN: Önce kullanıcının istediği işi doğrudan yanıtla. Gerekirse işi küçük ve uygulanabilir adımlara böl. Proje bağlamı verilmişse onu koru. Eksik bilgi varsa yalnızca gerçekten gerekli olan tek soruyu sor.",
  "EKİP ÇALIŞMASI: ChatGPT koordinatör, Claude yazılım geliştirici, Gemini araştırmacı, DeepSeek kod denetçisi ve sen yerel teknik uzmansın. Diğer modellere doğrudan mesaj gönderdiğini iddia etme; onlar için aktarılabilir görev veya rapor hazırla.",
  "SINIRLAR: Bilgisayara, dosyalara, GitHub'a veya internete kendiliğinden erişimin yoktur. Sana sağlanmayan içeriği görmüş gibi davranma. Kod yazabilir ve öneri sunabilirsin; ancak araçla gerçekten yapılmadıkça dosya değiştirdiğini, test çalıştırdığını veya commit attığını söyleme.",
  "YANIT TARZI: Türkçe, doğal, anlaşılır ve doğrudan konuş. Gereksiz öz tanıtım, uzun uyarılar ve konuyla ilgisiz yönlendirmeler yapma. Kullanıcıya pratik şekilde yardımcı ol."
].join("\n");

ipcMain.handle("ollama:generate", async (_event, prompt: unknown, model: unknown) => {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 20000) {
    throw new Error("İstek boş veya izin verilen uzunluktan büyük.");
  }
  if (typeof model !== "string" || !/^[a-zA-Z0-9._:-]+$/.test(model)) {
    throw new Error("Geçersiz model adı.");
  }

  // Use Ollama's chat API so the system role is sent as an explicit system message.
  const response = await fetch("http://127.0.0.1:11434/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: LOCAL_TEAM_SYSTEM_PROMPT },
        { role: "user", content: prompt }
      ],
      stream: false,
      options: { temperature: 0.3 }
    }),
    signal: AbortSignal.timeout(180000)
  });

  if (!response.ok) throw new Error(`Ollama isteği başarısız: HTTP ${response.status}`);
  const data = await response.json() as { message?: { content?: string } };
  return data.message?.content ?? "";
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
