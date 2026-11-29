import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { runEngineerTask, type AgentRun, type LlmCall, type Outcome } from "./agent";

export type TaskStatus = "queued" | Outcome;

export interface TaskRecord {
  id: string;
  project: string;
  title: string;
  description: string;
  assignee: "ollama";
  status: TaskStatus;
  model: string | null;
  createdAt: number;
  updatedAt: number;
  run: AgentRun | null;
}

export interface CreateTaskInput { project: string; title: string; description: string }

/** Görevleri diske yazar; uygulama kapanıp açılınca kaybolmaz. */
export class TaskStore {
  private tasks: TaskRecord[] = [];

  constructor(private readonly file: string) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { tasks?: TaskRecord[] };
      this.tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
    } catch { /* ilk açılış */ }
    // Uygulama görev sürerken kapandıysa sahte "çalışıyor" durumu bırakma.
    let dirty = false;
    for (const t of this.tasks) {
      if (t.status === "running" || t.status === "queued") {
        t.status = "failed";
        if (t.run) { t.run.outcome = "failed"; t.run.unmet = ["Uygulama kapandığı için görev yarıda kaldı."]; }
        dirty = true;
      }
    }
    if (dirty) this.save();
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, tasks: this.tasks }, null, 2));
    fs.renameSync(tmp, this.file);
  }

  list(): TaskRecord[] { return [...this.tasks].sort((a, b) => b.createdAt - a.createdAt).map(t => structuredClone(t)); }
  get(id: string): TaskRecord | undefined { const t = this.tasks.find(x => x.id === id); return t ? structuredClone(t) : undefined; }

  add(input: CreateTaskInput): TaskRecord {
    const now = Date.now();
    const rec: TaskRecord = { id: randomUUID(), ...input, assignee: "ollama", status: "queued", model: null, createdAt: now, updatedAt: now, run: null };
    this.tasks.push(rec);
    this.save();
    return structuredClone(rec);
  }

  patch(id: string, patch: Partial<Pick<TaskRecord, "status" | "model" | "run">>): TaskRecord {
    const t = this.tasks.find(x => x.id === id);
    if (!t) throw new Error("Görev bulunamadı.");
    Object.assign(t, patch, { updatedAt: Date.now() });
    this.save();
    return structuredClone(t);
  }

  remove(id: string): void {
    this.tasks = this.tasks.filter(t => t.id !== id);
    this.save();
  }
}

export interface ServiceDeps {
  store: TaskStore;
  /** Qwen'e (Ollama) gerçek istek atan fonksiyon; model adını da döndürür. */
  llm: LlmCall;
  modelName: () => string | null;
  emit: (task: TaskRecord) => void;
}

/** Kullanıcıdan gelen görevi doğrular, kaydeder ve Qwen mühendis hattına iletir. */
export class TaskService {
  private runningId: string | null = null;
  private readonly cancelled = new Set<string>();
  private readonly finished = new Map<string, Promise<void>>();

  constructor(private readonly deps: ServiceDeps) {}

  list(): TaskRecord[] { return this.deps.store.list(); }

  create(input: CreateTaskInput): TaskRecord {
    const title = input.title.trim();
    const description = input.description.trim();
    const project = input.project.trim() || "Genel";
    if (!title) throw new Error("Görev başlığı boş olamaz.");
    if (description.length < 10) throw new Error("Görev açıklaması çok kısa; ne yapılması gerektiğini en az bir cümleyle yaz.");
    if (description.length > 8000 || title.length > 200 || project.length > 200) throw new Error("Görev metni izin verilen uzunluğu aşıyor.");
    return this.deps.store.add({ project, title, description });
  }

  /** Görevi başlatır ve hemen döner; ilerleme `emit` ile iletilir. */
  start(id: string): TaskRecord {
    const task = this.deps.store.get(id);
    if (!task) throw new Error("Görev bulunamadı.");
    if (this.runningId) throw new Error("Yerel model aynı anda tek görev çalıştırabilir; mevcut görevin bitmesini bekle veya iptal et.");
    const model = this.deps.modelName();
    if (!model) throw new Error("Qwen/Ollama bağlı değil veya model bulunamadı; görev başlatılmadı.");

    this.runningId = id;
    this.cancelled.delete(id);
    const started = this.deps.store.patch(id, { status: "running", model, run: null });
    this.deps.emit(started);

    const job = runEngineerTask(this.deps.llm, { project: task.project, title: task.title, description: task.description }, {
      isCancelled: () => this.cancelled.has(id),
      onUpdate: run => {
        try { this.deps.emit(this.deps.store.patch(id, { run })); } catch { /* görev silinmiş olabilir */ }
      }
    }).then(final => {
      try { this.deps.emit(this.deps.store.patch(id, { status: final.outcome, run: final })); } catch { /* silinmiş */ }
    }).catch(error => {
      const message = error instanceof Error ? error.message : String(error);
      try { this.deps.emit(this.deps.store.patch(id, { status: "failed" })); } catch { /* silinmiş */ }
      console.error("Görev hattı beklenmeyen hata:", message);
    }).finally(() => { this.runningId = null; this.cancelled.delete(id); this.finished.delete(id); });
    this.finished.set(id, job);
    return started;
  }

  cancel(id: string): void { if (this.runningId === id) this.cancelled.add(id); }

  remove(id: string): void {
    if (this.runningId === id) throw new Error("Çalışan görev silinemez; önce iptal et.");
    this.deps.store.remove(id);
  }

  /** Testler ve kapanış için: görevin bitmesini bekler. */
  async whenFinished(id: string): Promise<void> { await this.finished.get(id); }
}
