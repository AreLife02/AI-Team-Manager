/// <reference types="vite/client" />

declare global {
  type ProviderId = "ollama" | "anthropic" | "openai" | "gemini" | "deepseek";
  type ConnectionState = "no-key" | "connected" | "invalid-key" | "unreachable" | "error";
  type ProviderStatus = {
    id: ProviderId; name: string; role: string; requiresKey: boolean; hasKey: boolean;
    state: ConnectionState; message: string; models: string[]; selectedModel: string | null; checkedAt: number | null;
  };
  type GenerateResult = { provider: ProviderId; model: string; text: string; durationMs: number };

  type TaskOutcome = "running" | "completed" | "needs-review" | "failed" | "cancelled";
  type AgentRunView = {
    phase: "analyze" | "plan" | "execute" | "verify" | "revise" | "done";
    outcome: TaskOutcome;
    analysis: { summary: string; needsCode: boolean; requirements: string[]; unknowns: string[] } | null;
    steps: Array<{ title: string; deliverable: string; status: "pending" | "running" | "done" | "failed"; output: string; attempts: number; problems: string[] }>;
    final: string;
    checks: Array<{ requirement: string; met: boolean; grounded: boolean; evidence: string }>;
    unmet: string[];
    log: Array<{ at: number; level: "info" | "warn" | "error"; text: string }>;
    llmCalls: number;
  };
  type TaskRecord = {
    id: string; project: string; title: string; description: string; assignee: "ollama";
    status: "queued" | TaskOutcome; model: string | null; createdAt: number; updatedAt: number; run: AgentRunView | null;
  };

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
      qwenAsk: (prompt: string) => Promise<GenerateResult>;
      tasks: {
        list: () => Promise<TaskRecord[]>;
        create: (input: { project: string; title: string; description: string }) => Promise<TaskRecord>;
        start: (id: string) => Promise<TaskRecord>;
        cancel: (id: string) => Promise<void>;
        remove: (id: string) => Promise<void>;
        onChanged: (callback: (task: TaskRecord) => void) => () => void;
      };
      openExternal: (url: string) => Promise<void>;
    };
  }
}
export {};
