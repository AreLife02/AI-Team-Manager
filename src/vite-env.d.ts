/// <reference types="vite/client" />

type OllamaModel = { name: string; size: number };
type OllamaStatus = { connected: boolean; models: OllamaModel[]; error?: string };

declare global {
  interface Window {
    teamApi?: {
      ollamaStatus: () => Promise<OllamaStatus>;
      ollamaGenerate: (prompt: string, model: string) => Promise<string>;
      openExternal: (url: string) => Promise<void>;
    };
  }
}
export {};