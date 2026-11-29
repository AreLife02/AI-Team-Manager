import { ProviderError, type ProviderId } from "./types";

export interface ProviderDefinition {
  id: ProviderId;
  name: string;
  role: string;
  requiresKey: boolean;
  baseUrl: string;
  keyHelpUrl?: string;
}

export const PROVIDERS: ProviderDefinition[] = [
  { id: "ollama", name: "Qwen (Ollama)", role: "Yerel teknik asistan", requiresKey: false, baseUrl: "http://127.0.0.1:11434" },
  { id: "anthropic", name: "Claude", role: "Yazılım geliştirme", requiresKey: true, baseUrl: "https://api.anthropic.com", keyHelpUrl: "https://console.anthropic.com/settings/keys" },
  { id: "openai", name: "ChatGPT", role: "Koordinatör", requiresKey: true, baseUrl: "https://api.openai.com/v1", keyHelpUrl: "https://platform.openai.com/api-keys" },
  { id: "gemini", name: "Gemini", role: "Araştırma", requiresKey: true, baseUrl: "https://generativelanguage.googleapis.com/v1beta", keyHelpUrl: "https://aistudio.google.com/apikey" },
  { id: "deepseek", name: "DeepSeek", role: "Kod inceleme", requiresKey: true, baseUrl: "https://api.deepseek.com", keyHelpUrl: "https://platform.deepseek.com/api_keys" }
];

export function getDefinition(id: ProviderId): ProviderDefinition {
  const def = PROVIDERS.find(p => p.id === id);
  if (!def) throw new ProviderError(`Bilinmeyen sağlayıcı: ${id}`, "error");
  return def;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AdapterContext {
  fetch: FetchLike;
  baseUrlFor: (id: ProviderId) => string;
  timeoutMs?: number;
}

async function request(ctx: AdapterContext, url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  let response: Response;
  try {
    response = await ctx.fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ProviderError(`Sunucuya ulaşılamadı: ${reason}`, "unreachable");
  }
  if (response.status === 401 || response.status === 403) {
    throw new ProviderError(`API anahtarı reddedildi (HTTP ${response.status}).`, "invalid-key", response.status);
  }
  if (!response.ok) {
    let detail = "";
    try { detail = (await response.text()).slice(0, 300); } catch { /* yoksay */ }
    throw new ProviderError(`Sağlayıcı hatası: HTTP ${response.status}${detail ? " – " + detail : ""}`, "error", response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new ProviderError("Sağlayıcı geçersiz (JSON olmayan) yanıt döndürdü.", "error", response.status);
  }
}

const asObj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? v as Record<string, unknown> : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Sağlayıcıdan gerçek model listesini çeker. Anahtar geçerli değilse hata fırlatır. */
export async function listModels(ctx: AdapterContext, id: ProviderId, apiKey: string | null): Promise<string[]> {
  const base = ctx.baseUrlFor(id);
  const timeout = ctx.timeoutMs ?? 8000;
  switch (id) {
    case "ollama": {
      const data = asObj(await request(ctx, `${base}/api/tags`, {}, 2500));
      return asArr(data.models).map(m => String(asObj(m).name)).filter(Boolean);
    }
    case "anthropic": {
      const data = asObj(await request(ctx, `${base}/v1/models?limit=100`, {
        headers: { "x-api-key": apiKey ?? "", "anthropic-version": "2023-06-01" }
      }, timeout));
      return asArr(data.data).map(m => String(asObj(m).id)).filter(Boolean);
    }
    case "openai":
    case "deepseek": {
      const data = asObj(await request(ctx, `${base}/models`, {
        headers: { Authorization: `Bearer ${apiKey ?? ""}` }
      }, timeout));
      const ids = asArr(data.data).map(m => String(asObj(m).id)).filter(Boolean);
      // OpenAI listesinde embedding/ses/görsel modelleri de var; sohbet için uygun olanları ayıkla.
      return id === "openai" ? ids.filter(m => /^(gpt-|o\d|chatgpt-)/.test(m) && !/(embed|audio|tts|whisper|image|realtime|transcribe|moderation|search)/.test(m)) : ids;
    }
    case "gemini": {
      const data = asObj(await request(ctx, `${base}/models?pageSize=200`, {
        headers: { "x-goog-api-key": apiKey ?? "" }
      }, timeout));
      return asArr(data.models)
        .map(asObj)
        .filter(m => asArr(m.supportedGenerationMethods).includes("generateContent"))
        .map(m => String(m.name).replace(/^models\//, ""));
    }
  }
}

export interface GenerateOptions {
  system?: string;
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export async function generate(
  ctx: AdapterContext,
  id: ProviderId,
  apiKey: string | null,
  model: string,
  prompt: string,
  opts: GenerateOptions = {}
): Promise<string> {
  const { system } = opts;
  const base = ctx.baseUrlFor(id);
  const timeout = opts.timeoutMs ?? ctx.timeoutMs ?? 180000;
  const json = (body: unknown, headers: Record<string, string>): RequestInit => ({
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body)
  });

  switch (id) {
    case "ollama": {
      // /api/chat: sistem mesajı gerçek "system" rolüyle gider (ham /api/generate'e yapıştırılmaz).
      const messages = [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }];
      const body: Record<string, unknown> = {
        model, messages, stream: false, keep_alive: "30m",
        options: { temperature: opts.temperature ?? 0.2, num_ctx: 4096, num_predict: opts.maxTokens ?? 900 }
      };
      if (opts.json) body.format = "json";
      const data = asObj(await request(ctx, `${base}/api/chat`, json(body, {}), timeout));
      return String(asObj(data.message).content ?? "");
    }
    case "anthropic": {
      const data = asObj(await request(ctx, `${base}/v1/messages`, json({
        model, max_tokens: opts.maxTokens ?? 4096, system, temperature: opts.temperature, messages: [{ role: "user", content: prompt }]
      }, { "x-api-key": apiKey ?? "", "anthropic-version": "2023-06-01" }), timeout));
      return asArr(data.content).map(asObj).filter(b => b.type === "text").map(b => String(b.text)).join("");
    }
    case "openai":
    case "deepseek": {
      const messages = [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }];
      const data = asObj(await request(ctx, `${base}/chat/completions`, json({ model, messages, temperature: opts.temperature, max_tokens: opts.maxTokens }, { Authorization: `Bearer ${apiKey ?? ""}` }), timeout));
      const choice = asObj(asArr(data.choices)[0]);
      return String(asObj(choice.message).content ?? "");
    }
    case "gemini": {
      const body: Record<string, unknown> = { contents: [{ role: "user", parts: [{ text: prompt }] }] };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      const data = asObj(await request(ctx, `${base}/models/${encodeURIComponent(model)}:generateContent`, json(body, { "x-goog-api-key": apiKey ?? "" }), timeout));
      const candidate = asObj(asArr(data.candidates)[0]);
      return asArr(asObj(candidate.content).parts).map(p => String(asObj(p).text ?? "")).join("");
    }
  }
}
