export type ProviderId = "ollama" | "anthropic" | "openai" | "gemini" | "deepseek";

export type ConnectionState =
  | "no-key"        // API anahtarı girilmemiş: model çalışıyor gibi gösterilmez
  | "connected"     // Anahtar/sunucu gerçek bir istekle doğrulandı
  | "invalid-key"   // Sağlayıcı anahtarı reddetti (401/403)
  | "unreachable"   // Ağ hatası, zaman aşımı ya da sunucu kapalı
  | "error";        // Diğer sağlayıcı hataları (ör. 429, 5xx)

export interface ProviderStatus {
  id: ProviderId;
  name: string;
  role: string;
  requiresKey: boolean;
  hasKey: boolean;
  state: ConnectionState;
  message: string;
  models: string[];
  selectedModel: string | null;
  checkedAt: number | null;
}

export interface GenerateRequest {
  provider: ProviderId;
  prompt: string;
  system?: string;
  model?: string;
  /** Çıktının geçerli JSON olması istenir (Ollama'da format:"json" ile zorlanır). */
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface GenerateResult {
  provider: ProviderId;
  model: string;
  text: string;
  durationMs: number;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly kind: "no-key" | "invalid-key" | "unreachable" | "error",
    public readonly status?: number
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
