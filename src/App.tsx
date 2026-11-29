import { useEffect, useMemo, useState } from "react";
import TaskCenter from "./TaskCenter";
import { Bot, BrainCircuit, KeyRound, CircleHelp, Code2, Copy, ExternalLink, Github, Layers3, LoaderCircle, MessageSquare, RefreshCw, Search, Send, ShieldCheck, Sparkles, Terminal, Users } from "lucide-react";

const providers = [
  { id: "chatgpt", name: "ChatGPT", role: "Koordinatör", task: "Görevi netleştir, adımlara böl ve nihai kararları değerlendir.", url: "https://chatgpt.com", color: "mint" },
  { id: "claude", name: "Claude", role: "Yazılım geliştirici", task: "Onaylanan görevi mevcut mimariye uygun biçimde uygula ve değişen dosyaları açıkla.", url: "https://claude.ai", color: "orange" },
  { id: "gemini", name: "Gemini", role: "Araştırmacı", task: "Alternatif çözümleri, teknik riskleri ve güncel dokümantasyonu araştır.", url: "https://gemini.google.com", color: "blue" },
  { id: "deepseek", name: "DeepSeek", role: "Kod denetçisi", task: "Değişiklikleri hata, güvenlik, performans ve geriye dönük uyumluluk açısından incele.", url: "https://chat.deepseek.com", color: "violet" }
] as const;

const stateLabel: Record<ConnectionState, string> = { "no-key": "Anahtar yok", connected: "Bağlı", "invalid-key": "Anahtar geçersiz", unreachable: "Ulaşılamıyor", error: "Hata" };

export default function App() {
  const [project, setProject] = useState("MC Auto Base Finder");
  const [task, setTask] = useState("");
  const [active, setActive] = useState("chatgpt");
  const [statuses, setStatuses] = useState<ProviderStatus[]>([]);
  const [keyInputs, setKeyInputs] = useState<Partial<Record<ProviderId, string>>>({});
  const [checking, setChecking] = useState<ProviderId | "all" | null>(null);
  const [encryption, setEncryption] = useState<boolean | null>(null);
  const ollama = statuses.find(s => s.id === "ollama");
  const ollamaConnected = ollama?.state === "connected";
  const [localPrompt, setLocalPrompt] = useState("");
  const [localAnswer, setLocalAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const selected = providers.find(p => p.id === active)!;
  const prompt = useMemo(() => [
    "PROJE: " + project,
    "GÖREV: " + (task.trim() || "[Görevi buraya yaz]"),
    "ROLÜN: " + selected.role,
    "TALİMAT: " + selected.task,
    "KURALLAR: Var olmayan dosya veya özellik uydurma. Emin olmadığın noktaları belirt. Mevcut kodu görmeden dosya içeriğini değiştirdiğini iddia etme. Küçük ve doğrulanabilir adımlar öner."
  ].join("\n\n"), [project, task, selected]);

  async function refreshAll() {
    if (!window.teamApi) return;
    setChecking("all");
    try { setStatuses(await window.teamApi.providers.list()); await window.teamApi.providers.refresh(); setStatuses(await window.teamApi.providers.list()); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Durum alınamadı."); }
    finally { setChecking(null); }
  }

  function patchStatus(next: ProviderStatus) { setStatuses(list => list.map(s => s.id === next.id ? next : s)); }

  async function saveKey(id: ProviderId) {
    const key = keyInputs[id]?.trim();
    if (!key || !window.teamApi) return;
    setChecking(id); setNotice("");
    try { patchStatus(await window.teamApi.providers.setKey(id, key)); setKeyInputs(k => ({ ...k, [id]: "" })); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Anahtar kaydedilemedi."); }
    finally { setChecking(null); }
  }

  async function removeKey(id: ProviderId) {
    if (!window.teamApi) return;
    try { patchStatus(await window.teamApi.providers.clearKey(id)); } catch (error) { setNotice(error instanceof Error ? error.message : "Anahtar silinemedi."); }
  }

  async function recheck(id: ProviderId) {
    if (!window.teamApi) return;
    setChecking(id);
    try { patchStatus(await window.teamApi.providers.refresh(id) as ProviderStatus); } finally { setChecking(null); }
  }

  async function chooseModel(id: ProviderId, model: string) {
    if (!window.teamApi) return;
    try { patchStatus(await window.teamApi.providers.setModel(id, model)); } catch (error) { setNotice(error instanceof Error ? error.message : "Model seçilemedi."); }
  }

  useEffect(() => {
    void refreshAll();
    void window.teamApi?.providers.encryptionAvailable().then(setEncryption);
  }, []);

  async function runLocal() {
    if (!localPrompt.trim() || !ollamaConnected || !window.teamApi) return;
    setBusy(true); setLocalAnswer(""); setNotice("");
    try {
      setLocalAnswer((await window.teamApi.qwenAsk(localPrompt)).text);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Yerel model isteği başarısız.");
    } finally { setBusy(false); }
  }

  async function copyPrompt() {
    try { await navigator.clipboard.writeText(prompt); setNotice("Görev talimatı panoya kopyalandı."); }
    catch { setNotice("Kopyalama başarısız. Metni seçip elle kopyalayabilirsin."); }
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><BrainCircuit size={22}/></div><div><strong>AI Team</strong><span>MANAGER</span></div></div>
      <div className="workspace-label">ÇALIŞMA ALANI</div>
      <button className="nav-item active"><Layers3 size={17}/> Genel Bakış</button>
      <button className="nav-item" onClick={() => document.getElementById("team")?.scrollIntoView({behavior:"smooth"})}><Users size={17}/> Yapay zekâ ekibi</button>
      <button className="nav-item" onClick={() => document.getElementById("tasks")?.scrollIntoView({behavior:"smooth"})}><Code2 size={17}/> Görev merkezi</button>
      <button className="nav-item" onClick={() => document.getElementById("connections")?.scrollIntoView({behavior:"smooth"})}><KeyRound size={17}/> Model bağlantıları</button>
      <button className="nav-item" onClick={() => document.getElementById("local")?.scrollIntoView({behavior:"smooth"})}><Terminal size={17}/> Yerel model</button>
      <div className="sidebar-bottom"><div className="local-pill"><span className={statuses.some(x=>x.state==="connected") ? "dot online" : "dot"} />{statuses.filter(x=>x.state==="connected").length}/{statuses.length || 5} model bağlı</div><a href="https://github.com/AreLife02/AI-Team-Manager" target="_blank" rel="noreferrer"><Github size={15}/> GitHub deposu <ExternalLink size={12}/></a></div>
    </aside>
    <main className="main">
      <header className="topbar"><div><span className="eyebrow">KİŞİSEL GELİŞTİRME MERKEZİ</span><h1>Çalışma alanın</h1></div><div className="top-actions"><span className="free-tag"><Sparkles size={14}/> Ücretsiz öncelikli</span><button className="icon-btn" title="Bağlantıları yenile" onClick={() => void refreshAll()}><RefreshCw size={17}/></button></div></header>
      <section className="welcome"><div><span className="eyebrow light">AI TEAM MANAGER · v0.1.0</span><h2>Fikirden çalışan koda,<br/>birlikte ilerle.</h2><p>Dört çevrimiçi asistanı ücretsiz sohbet hesapların üzerinden koordine et. Yerel Qwen modelini de aynı çalışma alanında kullan.</p></div><div className="welcome-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit-core"><BrainCircuit size={42}/></div><span className="orbit-node node-a"><Code2/></span><span className="orbit-node node-b"><Search/></span><span className="orbit-node node-c"><ShieldCheck/></span></div></section>
      <section id="team" className="section"><div className="section-heading"><div><span className="eyebrow">EKİBİN</span><h2>Dört uzman, tek görev</h2></div><span className="muted">Ücretsiz web sohbeti · Manuel aktarım</span></div><div className="provider-grid">{providers.map((p,i)=><article className={`provider-card ${p.color}`} key={p.id}><div className="provider-top"><div className="provider-symbol">{p.id==="chatgpt"?<Bot/>:p.id==="claude"?<Code2/>:p.id==="gemini"?<Sparkles/>:<ShieldCheck/>}</div><span className="step-number">0{i+1}</span></div><h3>{p.name}</h3><span className="role">{p.role}</span><p>{p.task}</p><button className="open-provider" onClick={() => {setActive(p.id); window.open(p.url,"_blank","noopener,noreferrer");}}><MessageSquare size={15}/> Aç ve görevi gönder <ExternalLink size={13}/></button></article>)}</div></section>
      <section className="section task-section"><div className="section-heading"><div><span className="eyebrow">GÖREV MERKEZİ</span><h2>Ortak görev hazırla</h2></div><span className="muted">Her asistan için role özel talimat</span></div><div className="task-layout"><div className="task-form"><label>Proje adı</label><input value={project} onChange={e=>setProject(e.target.value)} placeholder="Örn. Minecraft modum"/><label>Yapılacak iş</label><textarea value={task} onChange={e=>setTask(e.target.value)} placeholder="Örn. Tarama motorundaki bellek kullanımını azalt..." rows={4}/><label>Görevi kime gönderiyorsun?</label><div className="role-tabs">{providers.map(p=><button key={p.id} className={active===p.id?"selected":""} onClick={()=>setActive(p.id)}>{p.name}</button>)}</div><div className="prompt-preview"><div className="preview-head"><span>HAZIRLANAN TALİMAT</span><button onClick={()=>void copyPrompt()}><Copy size={14}/> Kopyala</button></div><pre>{prompt}</pre></div><button className="primary-btn" onClick={()=>void copyPrompt()}><Copy size={16}/> Talimatı kopyala</button></div><aside className="workflow-note"><div className="note-icon"><CircleHelp/></div><h3>Nasıl kullanılır?</h3><ol><li>Proje ve görevi yaz.</li><li>Asistanın rolünü seç ve talimatı kopyala.</li><li>“Aç ve görevi gönder” ile sohbet sitesine geç.</li><li>Cevabı buraya veya proje notlarına geri getir.</li></ol><p>Ücretsiz hesapların kullanım limitleri sağlayıcılar tarafından belirlenir. Bu sürüm sitelere otomatik giriş yapmaz veya mesaj göndermez.</p></aside></div></section>
      <TaskCenter ollamaConnected={ollamaConnected} ollamaMessage={ollama?.message ?? "Ollama durumu henüz alınmadı."} />
      <section id="connections" className="section"><div className="section-heading"><div><span className="eyebrow">GERÇEK BAĞLANTILAR</span><h2>Model bağlantıları</h2></div><span className="muted">{encryption===false?"⚠ İşletim sistemi şifrelemesi yok: anahtarlar kaydedilemez":"Anahtarlar Windows şifrelemesiyle (DPAPI) saklanır"}</span></div><div className="conn-grid">{statuses.map(s=><article className={`conn-card ${s.state}`} key={s.id}><div className="conn-head"><div><h3>{s.name}</h3><span className="role">{s.role}</span></div><span className={`status-badge ${s.state}`}>{checking===s.id||(checking==="all"&&s.state!=="connected")?"Denetleniyor…":stateLabel[s.state]}</span></div><p className="conn-msg">{s.message}</p>{s.state==="connected"&&<select value={s.selectedModel??""} onChange={e=>void chooseModel(s.id,e.target.value)}>{s.models.map(m=><option key={m} value={m}>{m}</option>)}</select>}{s.requiresKey&&<div className="key-row"><input type="password" autoComplete="off" spellCheck={false} placeholder={s.hasKey?"Yeni anahtar ile değiştir":"API anahtarı yapıştır"} value={keyInputs[s.id]??""} onChange={e=>setKeyInputs(k=>({...k,[s.id]:e.target.value}))}/><button className="secondary-btn" disabled={!keyInputs[s.id]?.trim()||checking!==null} onClick={()=>void saveKey(s.id)}>Kaydet ve doğrula</button></div>}<div className="conn-actions"><button className="link-btn" onClick={()=>void recheck(s.id)} disabled={checking!==null}><RefreshCw size={12}/> Yeniden dene</button>{s.requiresKey&&s.hasKey&&<button className="link-btn danger" onClick={()=>void removeKey(s.id)}>Anahtarı sil</button>}</div></article>)}{!window.teamApi&&<p className="notice">Model bağlantıları yalnızca masaüstü uygulamasında çalışır.</p>}</div></section>
      <section id="local" className="section"><div className="section-heading"><div><span className="eyebrow">YEREL YARDIMCI</span><h2>Ollama bağlantısı</h2></div><span className={ollamaConnected?"status connected":"status"}><span className="dot"/> {ollamaConnected?"Bağlı":"Bağlantı yok"}</span></div><div className="local-panel"><div className="local-info"><div className="local-large-icon"><Terminal/></div><div><h3>Bilgisayarındaki Qwen</h3><p>{ollamaConnected ? ollama!.models.join(" · ") : ollama?.message || "Ollama uygulamasını başlat ve yeniden dene."}</p></div><button className="secondary-btn" onClick={()=>void recheck("ollama")}><RefreshCw size={15}/> Yenile</button></div><label>Qwen mühendise hızlı soru (rol ve kurallar uygulanır; uzun görevler için Görev merkezini kullan)</label><textarea rows={3} value={localPrompt} onChange={e=>setLocalPrompt(e.target.value)} placeholder="Qwen'e soracağın soruyu yaz..."/><button className="primary-btn" disabled={busy || !ollamaConnected || !localPrompt.trim()} onClick={()=>void runLocal()}>{busy?<LoaderCircle className="spin" size={16}/>:<Send size={16}/>} {busy?"Yanıt hazırlanıyor...":"Qwen'e gönder"}</button>{notice&&<p className="notice">{notice}</p>}{localAnswer&&<pre className="local-answer">{localAnswer}</pre>}</div></section>
      <footer><span>AI Team Manager · İlk prototip</span><span>Ücretsiz erişim · Yerel öncelikli · Kontrol sende</span></footer>
    </main>
  </div>;
}