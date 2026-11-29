# AI Team Manager

A free-first Windows desktop workspace for coordinating AI assistants and a local Ollama model.

## Durum (Aşama 1: gerçek model bağlantıları)

- **Qwen / Ollama** (yerel, anahtarsız), **Claude** (Anthropic API), **ChatGPT** (OpenAI API), **Gemini** (Google AI API) ve **DeepSeek** API adaptörleri `electron/core/` altında.
- Durum, sağlayıcıya yapılan **gerçek bir model listesi isteğiyle** belirlenir. API anahtarı yoksa model "Anahtar yok" görünür; anahtar reddedilirse "Anahtar geçersiz", sunucuya ulaşılamazsa "Ulaşılamıyor" görünür. Hiçbir model varsayımla "çalışıyor" gösterilmez.
- API anahtarları yalnızca Electron `safeStorage` (Windows DPAPI) ile şifrelenerek kullanıcı veri klasörüne yazılır. Şifreleme kullanılamıyorsa anahtar kaydedilmez. Anahtar arayüze geri gönderilmez.
- Model adları sağlayıcıdan listelenir ve seçilebilir; sabit/uydurma model adı kullanılmaz.
- Henüz **yok**: görev yöneticisi, modeller arası aktarım, kalıcı proje hafızası, GitHub / MC Auto Base Finder entegrasyonu.
- Web sohbet sitelerini açıp manuel prompt kopyalama akışı hâlâ mevcuttur.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- Windows for the packaged installer
- Ollama running locally for local-model features

## Development

```powershell
npm install
npm run dev
```

Testler: `npm test` (sahte HTTP sunucusuyla adaptörleri ve anahtar deposunu sınar, gerçek API anahtarı gerekmez). The desktop app runs with Vite and Electron together. Use `npm run dev` only for browser-based UI work. Run `npm run build` to create the Windows NSIS installer.

## Build status

Windows installer CI mevcut. Kalıcı proje/görev geçmişi, yanıt karşılaştırma ve çok modelli orkestrasyon henüz uygulanmadı.

## Privacy

Sohbet sitelerinin parolaları toplanmaz. API anahtarları yalnızca yerelde şifreli saklanır ve sadece ilgili sağlayıcının resmi API adresine gönderilir. Yerel Ollama istekleri `127.0.0.1:11434` adresine gider.
