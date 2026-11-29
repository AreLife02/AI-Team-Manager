import { useEffect, useMemo, useState } from "react";
import { Bot, BrainCircuit, CircleHelp, Code2, Copy, ExternalLink, Github, Layers3, LoaderCircle, MessageSquare, RefreshCw, Search, Send, ShieldCheck, Sparkles, Terminal, Users } from "lucide-react";

const providers = [
  { id: "chatgpt", name: "ChatGPT", role: "Koordinatör", task: "Görevi netleştir, adımlara böl ve nihai kararları değerlendir.", url: "https://chatgpt.com", color: "mint" },
  { id: "claude", name: "Claude", role: "Yazılım geliştirici", task: "Onaylanan görevi mevcut mimariye uygun biçimde uygula ve değişen dosyaları açıkla.", url: "https://claude.ai", color: "orange" },
  { id: "gemini", name: "Gemini", role: "Araştırmacı", task: "Alternatif çözümleri, teknik riskleri ve güncel dokümantasyonu araştır.", url: "https://gemini.google.com", color: "blue" },
  { id: "deepseek", name: "DeepSeek", role: "Kod denetçisi", task: "Değişiklikleri hata, güvenlik, performans ve geriye dönük uyumluluk açısından incele.", url: "https://chat.deepseek.com", color: "violet" }
] as const;

export default function App() {
  const [project, setProject] = useState("MC Auto Base Finder");
  const [task, setTask] = useState("");
  const [active, setActive] = useState("chatgpt");
  const [ollama, setOllama] = useState<{ connected: boolean; models: {name:string;size:number}[]; error?:string }>({ connected: false, models: [] });
  const [localPrompt, setLocalPrompt] = useState("");
  const [selectedModel, setSelectedModel] = useState("");
  const [localAnswer, setLocalAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const selected = providers.find(p => p.id === active)!;
  const currentModel = ollama.models.find(model => model.name === selectedModel)?.name ?? ollama.models[0]?.name ?? "";
  const prompt = useMemo(() => [
    "PROJE: " + project,
    "GÖREV: " + (task.trim() || "[Görevi buraya yaz]"),
    "ROLÜN: " + selected.role,
    "TALİMAT: " + selected.task,
    "KURALLAR: Var olmayan dosya veya özellik uydurma. Emin olmadığın noktaları belirt. Mevcut kodu görmeden dosya içeriğini değiştirdiğini iddia etme. Küçük ve doğrulanabilir adımlar öner."
  ].join("\n\n"), [project, task, selected]);

  async function refreshOllama() {
    if (!window.teamApi) {
      setOllama({ connected: false, models: [], error: "Ollama bağlantısı yalnızca masaüstü uygulamasında kullanılabilir." });
      return;
    }
    setOllama(await window.teamApi.ollamaStatus());
  }

  useEffect(() => { void refreshOllama(); }, []);

  async function runLocal() {
    if (!localPrompt.trim() || !currentModel || !window.teamApi) return;
    setBusy(true); setLocalAnswer(""); setNotice("");
    try {
      setLocalAnswer(await window.teamApi.ollamaGenerate(localPrompt, currentModel));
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
      <button className="nav-item" onClick={() => document.getElementById("local")?.scrollIntoView({behavior:"smooth"})}><Terminal size={17}/> Yerel model</button>
      <div className="sidebar-bottom"><div className="local-pill"><span className={ollama.connected ? "dot online" : "dot"} />{ollama.connected ? "Ollama bağlı" : "Ollama çevrimdışı"}</div><a href="https://github.com/AreLife02/AI-Team-Manager" target="_blank" rel="noreferrer"><Github size={15}/> GitHub deposu <ExternalLink size={12}/></a></div>
    </aside>
    <main className="main">
      <header className="topbar"><div><span className="eyebrow">KİŞİSEL GELİŞTİRME MERKEZİ</span><h1>Çalışma alanın</h1></div><div className="top-actions"><span className="free-tag"><Sparkles size={14}/> Ücretsiz öncelikli</span><button className="icon-btn" title="Ollama durumunu yenile" onClick={() => void refreshOllama()}><RefreshCw size={17}/></button></div></header>
      <section className="welcome"><div><span className="eyebrow light">AI TEAM MANAGER · v0.1.0</span><h2>Fikirden çalışan koda,<br/>birlikte ilerle.</h2><p>Dört çevrimiçi asistanı ücretsiz sohbet hesapların üzerinden koordine et. Yerel Qwen modelini de aynı çalışma alanında kullan.</p></div><div className="welcome-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit-core"><BrainCircuit size={42}/></div><span className="orbit-node node-a"><Code2/></span><span className="orbit-node node-b"><Search/></span><span className="orbit-node node-c"><ShieldCheck/></span></div></section>
      <section id="team" className="section"><div className="section-heading"><div><span className="eyebrow">EKİBİN</span><h2>Dört uzman, tek görev</h2></div><span className="muted">Ücretsiz web sohbeti · Manuel aktarım</span></div><div className="provider-grid">{providers.map((p,i)=><article className={`provider-card ${p.color}`} key={p.id}><div className="provider-top"><div className="provider-symbol">{p.id==="chatgpt"?<Bot/>:p.id==="claude"?<Code2/>:p.id==="gemini"?<Sparkles/>:<ShieldCheck/>}</div><span className="step-number">0{i+1}</span></div><h3>{p.name}</h3><span className="role">{p.role}</span><p>{p.task}</p><button className="open-provider" onClick={() => {setActive(p.id); window.open(p.url,"_blank","noopener,noreferrer");}}><MessageSquare size={15}/> Aç ve görevi gönder <ExternalLink size={13}/></button></article>)}</div></section>
      <section className="section task-section"><div className="section-heading"><div><span className="eyebrow">GÖREV MERKEZİ</span><h2>Ortak görev hazırla</h2></div><span className="muted">Her asistan için role özel talimat</span></div><div className="task-layout"><div className="task-form"><label>Proje adı</label><input value={project} onChange={e=>setProject(e.target.value)} placeholder="Örn. Minecraft modum"/><label>Yapılacak iş</label><textarea value={task} onChange={e=>setTask(e.target.value)} placeholder="Örn. Tarama motorundaki bellek kullanımını azalt..." rows={4}/><label>Görevi kime gönderiyorsun?</label><div className="role-tabs">{providers.map(p=><button key={p.id} className={active===p.id?"selected":""} onClick={()=>setActive(p.id)}>{p.name}</button>)}</div><div className="prompt-preview"><div className="preview-head"><span>HAZIRLANAN TALİMAT</span><button onClick={()=>void copyPrompt()}><Copy size={14}/> Kopyala</button></div><pre>{prompt}</pre></div><button className="primary-btn" onClick={()=>void copyPrompt()}><Copy size={16}/> Talimatı kopyala</button></div><aside className="workflow-note"><div className="note-icon"><CircleHelp/></div><h3>Nasıl kullanılır?</h3><ol><li>Proje ve görevi yaz.</li><li>Asistanın rolünü seç ve talimatı kopyala.</li><li>“Aç ve görevi gönder” ile sohbet sitesine geç.</li><li>Cevabı buraya veya proje notlarına geri getir.</li></ol><p>Ücretsiz hesapların kullanım limitleri sağlayıcılar tarafından belirlenir. Bu sürüm sitelere otomatik giriş yapmaz veya mesaj göndermez.</p></aside></div></section>
      <section id="local" className="section"><div className="section-heading"><div><span className="eyebrow">YEREL YARDIMCI</span><h2>Ollama bağlantısı</h2></div><span className={ollama.connected?"status connected":"status"}><span className="dot"/> {ollama.connected?"Bağlı":"Bağlantı yok"}</span></div><div className="local-panel"><div className="local-info"><div className="local-large-icon"><Terminal/></div><div><h3>Bilgisayarındaki Qwen</h3><p>{ollama.connected ? ollama.models.map(m=>m.name).join(" · ") || "Model bulunamadı" : ollama.error || "Ollama uygulamasını başlat ve yeniden dene."}</p></div><button className="secondary-btn" onClick={()=>void refreshOllama()}><RefreshCw size={15}/> Yenile</button></div><label>Model seç</label><select value={currentModel} onChange={e=>setSelectedModel(e.target.value)} disabled={!ollama.models.length}>{ollama.models.map(model=><option key={model.name} value={model.name}>{model.name}</option>)}</select><label>Yerel modele görev ver</label><textarea rows={3} value={localPrompt} onChange={e=>setLocalPrompt(e.target.value)} placeholder="Qwen'e soracağın soruyu yaz..."/><button className="primary-btn" disabled={busy || !ollama.connected || !localPrompt.trim()} onClick={()=>void runLocal()}>{busy?<LoaderCircle className="spin" size={16}/>:<Send size={16}/>} {busy?"Yanıt hazırlanıyor...":"Qwen'e gönder"}</button>{notice&&<p className="notice">{notice}</p>}{localAnswer&&<pre className="local-answer">{localAnswer}</pre>}</div></section>
      <footer><span>AI Team Manager · İlk prototip</span><span>Ücretsiz erişim · Yerel öncelikli · Kontrol sende</span></footer>
    </main>
  </div>;
}