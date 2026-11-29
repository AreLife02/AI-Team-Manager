/// <reference types="vite/client" />

declare global {
  type ProviderId = "ollama" | "anthropic" | "openai" | "gemini" | "deepseek";
  type ConnectionState = "no-key" | "connected" | "invalid-key" | "unreachable" | "error";
  type ProviderStatus = {
    id: ProviderId; name: string; role: string; requiresKey: boolean; hasKey: boolean;
    state: ConnectionState; message: string; models: string[]; selectedModel: string | null; checkedAt: number | null;
  };
  type GenerateResult = { provider: ProviderId; model: string; text: string; durationMs: number };

  interface Window {
    teamApi?: {
      providers: {
        list: () => Promise<ProviderStatus[]>;
        refresh: (id?: ProviderId) => Promise<ProviderStatus | ProviderStatus[]>;
        setKey: (id: ProviderId, key: string) => Promise<ProviderStatus>;
        clearKey: (id: ProviderId) => Promise<ProviderStatus>;
        setModel: (id: ProviderId, model: string) => Promise<ProviderStatus>;
        generate: (req: { provider: ProviderId; prompt: string; system?: string; model?: string }) => Promise<GenerateResult>;
        encryptionAvailable: () => Promise<boolean>;
      };
      openExternal: (url: string) => Promise<void>;
    };
  }
}
export {};
