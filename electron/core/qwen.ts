import type { LlmCall } from "./agent";
import type { ProviderManager } from "./manager";

/** Görev hattının kullandığı LLM çağrısı: her istek Ollama'ya gerçek system mesajıyla gider. */
export function createQwenLlm(manager: ProviderManager): LlmCall {
  return async ({ system, prompt, json, maxTokens }) => {
    const result = await manager.generate({
      provider: "ollama", system, prompt, json, maxTokens,
      temperature: 0.2,
      timeoutMs: 600_000 // CPU üzerinde 3B model yavaş olabilir
    });
    return result.text;
  };
}

/** Görev başlatılırken kullanılacak doğrulanmış model adı; Ollama bağlı değilse null. */
export function qwenModelName(manager: ProviderManager): string | null {
  const s = manager.list().find(p => p.id === "ollama");
  return s && s.state === "connected" ? s.selectedModel : null;
}
