import { PROVIDERS, generate, getDefinition, listModels, type AdapterContext, type FetchLike } from "./adapters";
import type { KeyStore } from "./keystore";
import { ProviderError, type GenerateRequest, type GenerateResult, type ProviderId, type ProviderStatus } from "./types";

export interface ManagerOptions {
  fetch?: FetchLike;
  baseUrlOverrides?: Partial<Record<ProviderId, string>>;
  timeoutMs?: number;
}

/** Tercih sırası: ilk eşleşen model varsayılan seçilir; yoksa listenin ilk modeli. */
const PREFERRED: Record<ProviderId, RegExp[]> = {
  ollama: [/qwen2\.5:3b/i, /qwen/i],
  anthropic: [/sonnet/i, /opus/i],
  openai: [/^gpt-/i],
  gemini: [/flash/i, /pro/i],
  deepseek: [/chat/i]
};

export class ProviderManager {
  private readonly statuses = new Map<ProviderId, ProviderStatus>();
  private readonly ctx: AdapterContext;

  constructor(private readonly store: KeyStore, options: ManagerOptions = {}) {
    this.ctx = {
      fetch: options.fetch ?? ((url, init) => fetch(url, init)),
      baseUrlFor: id => options.baseUrlOverrides?.[id] ?? getDefinition(id).baseUrl,
      timeoutMs: options.timeoutMs
    };
    for (const def of PROVIDERS) {
      this.statuses.set(def.id, {
        id: def.id, name: def.name, role: def.role, requiresKey: def.requiresKey,
        hasKey: !def.requiresKey || store.hasKey(def.id),
        state: def.requiresKey && !store.hasKey(def.id) ? "no-key" : "unreachable",
        message: def.requiresKey && !store.hasKey(def.id) ? "API anahtarı girilmedi." : "Henüz denetlenmedi.",
        models: [], selectedModel: store.getModel(def.id), checkedAt: null
      });
    }
  }

  list(): ProviderStatus[] { return PROVIDERS.map(p => ({ ...this.statuses.get(p.id)! })); }

  private pickModel(id: ProviderId, models: string[]): string | null {
    const saved = this.store.getModel(id);
    if (saved && models.includes(saved)) return saved;
    for (const re of PREFERRED[id]) {
      const hit = models.find(m => re.test(m));
      if (hit) return hit;
    }
    return models[0] ?? null;
  }

  /** Gerçek bir ağ isteğiyle bağlantıyı doğrular; sonucu durum olarak saklar. */
  async refresh(id: ProviderId): Promise<ProviderStatus> {
    const def = getDefinition(id);
    const current = this.statuses.get(id)!;
    const hasKey = !def.requiresKey || this.store.hasKey(id);
    const base: ProviderStatus = { ...current, hasKey, checkedAt: Date.now() };

    if (def.requiresKey && !hasKey) {
      return this.commit({ ...base, state: "no-key", message: "API anahtarı girilmedi.", models: [], selectedModel: null });
    }
    const key = def.requiresKey ? this.store.getKey(id) : null;
    if (def.requiresKey && !key) {
      return this.commit({ ...base, state: "error", message: "Kayıtlı anahtar çözülemedi; anahtarı yeniden gir.", models: [], selectedModel: null });
    }
    try {
      const models = await listModels(this.ctx, id, key);
      if (!models.length) {
        return this.commit({ ...base, state: "error", message: def.requiresKey ? "Bağlantı var ama kullanılabilir model bulunamadı." : "Ollama çalışıyor ama yüklü model yok.", models: [], selectedModel: null });
      }
      const selectedModel = this.pickModel(id, models);
      return this.commit({ ...base, state: "connected", message: `${models.length} model bulundu.`, models, selectedModel });
    } catch (error) {
      const e = error instanceof ProviderError ? error : new ProviderError(String(error), "error");
      const state = e.kind === "no-key" ? "no-key" : e.kind;
      return this.commit({ ...base, state, message: e.message, models: [], selectedModel: null });
    }
  }

  async refreshAll(): Promise<ProviderStatus[]> {
    await Promise.all(PROVIDERS.map(p => this.refresh(p.id)));
    return this.list();
  }

  /** Anahtarı kaydeder ve hemen doğrular. Doğrulanamazsa anahtar yine saklanır, durum hatayı gösterir. */
  async setKey(id: ProviderId, key: string): Promise<ProviderStatus> {
    if (!getDefinition(id).requiresKey) throw new Error("Bu sağlayıcı API anahtarı gerektirmez.");
    this.store.setKey(id, key);
    return this.refresh(id);
  }

  clearKey(id: ProviderId): ProviderStatus {
    this.store.clearKey(id);
    const cur = this.statuses.get(id)!;
    return this.commit({ ...cur, hasKey: false, state: "no-key", message: "API anahtarı silindi.", models: [], selectedModel: null, checkedAt: Date.now() });
  }

  setModel(id: ProviderId, model: string): ProviderStatus {
    const cur = this.statuses.get(id)!;
    if (!cur.models.includes(model)) throw new Error("Model bu sağlayıcının listesinde yok.");
    this.store.setModel(id, model);
    return this.commit({ ...cur, selectedModel: model });
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    if (!req.prompt.trim()) throw new ProviderError("İstek boş.", "error");
    if (req.prompt.length > 200_000) throw new ProviderError("İstek çok uzun.", "error");
    const def = getDefinition(req.provider);
    const key = def.requiresKey ? this.store.getKey(req.provider) : null;
    if (def.requiresKey && !key) throw new ProviderError(`${def.name} için API anahtarı yok.`, "no-key");

    let model = req.model ?? this.statuses.get(req.provider)!.selectedModel;
    if (!model) {
      // Henüz doğrulanmadıysa önce doğrula (uydurma model adı kullanma).
      const status = await this.refresh(req.provider);
      model = status.selectedModel;
      if (!model) throw new ProviderError(`${def.name} kullanılamıyor: ${status.message}`, status.state === "no-key" ? "no-key" : status.state === "invalid-key" ? "invalid-key" : status.state === "unreachable" ? "unreachable" : "error");
    }
    if (!/^[a-zA-Z0-9._:\/-]+$/.test(model)) throw new ProviderError("Geçersiz model adı.", "error");

    const started = Date.now();
    const text = await generate(this.ctx, req.provider, key, model, req.prompt, {
      system: req.system, json: req.json, temperature: req.temperature, maxTokens: req.maxTokens, timeoutMs: req.timeoutMs
    });
    return { provider: req.provider, model, text, durationMs: Date.now() - started };
  }

  private commit(status: ProviderStatus): ProviderStatus {
    this.statuses.set(status.id, status);
    return { ...status };
  }
}
