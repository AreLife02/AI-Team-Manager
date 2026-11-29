import { useEffect, useMemo, useState } from "react";
import { Check, Copy, LoaderCircle, Send, Square, Trash2, X } from "lucide-react";

const statusLabel: Record<TaskRecord["status"], string> = {
  queued: "Kuyrukta", running: "Çalışıyor", completed: "Tamamlandı (doğrulandı)",
  "needs-review": "İnceleme gerekli", failed: "Başarısız", cancelled: "İptal edildi"
};
const phaseLabel: Record<AgentRunView["phase"], string> = {
  analyze: "Analiz ediliyor", plan: "Plan hazırlanıyor", execute: "Adımlar uygulanıyor",
  verify: "Doğrulanıyor", revise: "Eksikler düzeltiliyor", done: "Bitti"
};

export default function TaskCenter({ ollamaConnected, ollamaMessage }: { ollamaConnected: boolean; ollamaMessage: string }) {
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [project, setProject] = useState("MC Auto Base Finder");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const api = window.teamApi;
    if (!api) return;
    void api.tasks.list().then(setTasks).catch(e => setError(e instanceof Error ? e.message : "Görevler yüklenemedi."));
    return api.tasks.onChanged(task => setTasks(list => list.some(t => t.id === task.id) ? list.map(t => t.id === task.id ? task : t) : [task, ...list]));
  }, []);

  const selected = useMemo(() => tasks.find(t => t.id === selectedId) ?? tasks[0] ?? null, [tasks, selectedId]);
  const busy = tasks.some(t => t.status === "running");

  async function submit() {
    if (!window.teamApi) return;
    setError("");
    try {
      const created = await window.teamApi.tasks.create({ project, title, description });
      setTasks(list => [created, ...list]); setSelectedId(created.id);
      setTitle(""); setDescription("");
      await window.teamApi.tasks.start(created.id);
    } catch (e) { setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : "Görev başlatılamadı."); }
  }

  async function act(fn: () => Promise<unknown>) {
    setError("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : "İşlem başarısız."); }
  }

  async function remove(id: string) {
    await act(async () => { await window.teamApi!.tasks.remove(id); setTasks(list => list.filter(t => t.id !== id)); });
  }

  async function copyResult() {
    if (!selected?.run?.final) return;
    try { await navigator.clipboard.writeText(selected.run.final); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { setError("Kopyalama başarısız."); }
  }

  const run = selected?.run ?? null;

  return <section id="tasks" className="section">
    <div className="section-heading"><div><span className="eyebrow">GÖREV MERKEZİ</span><h2>Qwen'e yazılım görevi ver</h2></div><span className="muted">Analiz → plan → uygulama → doğrulama</span></div>
    <div className="tc-layout">
      <div className="task-form">
        <label>Proje</label><input value={project} onChange={e => setProject(e.target.value)} />
        <label>Görev başlığı</label><input value={title} onChange={e => setTitle(e.target.value)} placeholder="Örn. Chunk tarama önbelleği ekle" />
        <label>Görev açıklaması</label><textarea rows={5} value={description} onChange={e => setDescription(e.target.value)} placeholder="Ne yapılmasını istiyorsun? Kısıtları ve beklenen davranışı yaz." />
        <button className="primary-btn" disabled={!ollamaConnected || busy || !title.trim() || description.trim().length < 10} onClick={() => void submit()}>
          {busy ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />} {busy ? "Bir görev çalışıyor…" : "Görevi Qwen'e ver"}
        </button>
        {!ollamaConnected && <p className="notice">Qwen/Ollama bağlı değil: {ollamaMessage}</p>}
        <p className="tc-hint">Yerel 3B model işlemcide çalışır; bir görev birkaç dakika sürebilir. Qwen dosyalarını göremez, komut çalıştıramaz: "Tamamlandı" yalnızca çözümün otomatik kontrollerden geçtiği anlamına gelir, kodun derlendiği veya test edildiği anlamına gelmez.</p>
        {error && <p className="notice">{error}</p>}
        <div className="tc-list">{tasks.map(t => <button key={t.id} className={`tc-item ${selected?.id === t.id ? "selected" : ""}`} onClick={() => setSelectedId(t.id)}>
          <span className="tc-item-title">{t.title}</span><span className={`tc-badge ${t.status}`}>{t.status === "running" && t.run ? phaseLabel[t.run.phase] : statusLabel[t.status]}</span>
        </button>)}{!tasks.length && <p className="tc-hint">Henüz görev yok.</p>}</div>
      </div>

      <div className="local-panel tc-detail">
        {!selected && <p className="tc-hint">Bir görev oluşturunca ilerleme ve sonuç burada görünür.</p>}
        {selected && <>
          <div className="tc-detail-head"><div><h3>{selected.title}</h3><span className="muted">{selected.project} · Qwen ({selected.model ?? "model yok"})</span></div>
            <span className={`tc-badge ${selected.status}`}>{selected.status === "running" && run ? phaseLabel[run.phase] : statusLabel[selected.status]}</span></div>
          <p className="tc-desc">{selected.description}</p>

          {run?.analysis && <div className="tc-block"><strong>Gereksinimler</strong><ul className="tc-reqs">{run.analysis.requirements.map(r => {
            const c = run.checks.find(x => x.requirement === r);
            const ok = c?.met && c.grounded;
            return <li key={r}>{c ? (ok ? <Check size={13} className="ok" /> : <X size={13} className="bad" />) : <span className="tc-dot" />} {r}</li>;
          })}</ul></div>}

          {run && run.steps.length > 0 && <div className="tc-block"><strong>Adımlar</strong><ol className="tc-steps">{run.steps.map((s, i) => <li key={i} className={s.status}>
            <span>{s.title}</span><span className="muted">{s.status === "running" ? "çalışıyor…" : s.status === "done" ? `tamam${s.attempts > 1 ? ` (${s.attempts}. denemede)` : ""}` : s.status === "failed" ? "başarısız" : "bekliyor"}</span>
            {s.status === "failed" && s.problems.map((p, j) => <em key={j}>{p}</em>)}</li>)}</ol></div>}

          {selected.status === "running" && <div className="tc-running"><LoaderCircle className="spin" size={15} /> {run ? phaseLabel[run.phase] : "Başlatılıyor"}… <button className="link-btn" onClick={() => void act(() => window.teamApi!.tasks.cancel(selected.id))}><Square size={11} /> İptal</button></div>}

          {run && run.unmet.length > 0 && selected.status !== "running" && <div className="tc-block warn"><strong>{selected.status === "failed" ? "Hata" : "Tamamlandı denmedi çünkü"}</strong><ul>{run.unmet.map((u, i) => <li key={i}>{u}</li>)}</ul></div>}

          {run?.final && <div className="tc-block"><div className="preview-head"><span>{selected.status === "completed" ? "DOĞRULANMIŞ ÇÖZÜM" : "ÇÖZÜM TASLAĞI (DOĞRULANMADI)"}</span><button onClick={() => void copyResult()}><Copy size={14} /> {copied ? "Kopyalandı" : "Kopyala"}</button></div><pre className="local-answer">{run.final}</pre></div>}

          {run && run.log.length > 0 && <details className="tc-log"><summary>Olay günlüğü ({run.log.length}) · {run.llmCalls} model çağrısı</summary>{run.log.map((l, i) => <div key={i} className={l.level}>{new Date(l.at).toLocaleTimeString("tr-TR")} · {l.text}</div>)}</details>}

          <div className="tc-actions">
            {selected.status !== "running" && selected.status !== "queued" && <button className="secondary-btn" disabled={!ollamaConnected || busy} onClick={() => void act(() => window.teamApi!.tasks.start(selected.id))}>Yeniden çalıştır</button>}
            {selected.status === "queued" && <button className="secondary-btn" disabled={!ollamaConnected || busy} onClick={() => void act(() => window.teamApi!.tasks.start(selected.id))}>Başlat</button>}
            {selected.status !== "running" && <button className="link-btn danger" onClick={() => void remove(selected.id)}><Trash2 size={12} /> Sil</button>}
          </div>
        </>}
      </div>
    </div>
  </section>;
}
