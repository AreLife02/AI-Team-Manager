import { ANALYZE_PROMPT, ENGINEER_SYSTEM, PLAN_PROMPT, REVISE_PROMPT, STEP_PROMPT, VERIFY_PROMPT } from "./roles";

export type LlmCall = (req: { system: string; prompt: string; json?: boolean; maxTokens?: number }) => Promise<string>;

export type Outcome = "running" | "completed" | "needs-review" | "failed" | "cancelled";
export type Phase = "analyze" | "plan" | "execute" | "verify" | "revise" | "done";

export interface Analysis {
  summary: string;
  taskType: "code" | "review" | "research" | "other";
  needsCode: boolean;
  requirements: string[];
  unknowns: string[];
}

export interface StepRecord {
  title: string;
  deliverable: string;
  status: "pending" | "running" | "done" | "failed";
  output: string;
  attempts: number;
  problems: string[];
}

export interface RequirementCheck {
  requirement: string;
  met: boolean;
  grounded: boolean;
  evidence: string;
}

export interface LogEntry { at: number; level: "info" | "warn" | "error"; text: string }

export interface AgentRun {
  phase: Phase;
  outcome: Outcome;
  analysis: Analysis | null;
  steps: StepRecord[];
  final: string;
  checks: RequirementCheck[];
  /** Tamamlandı denmesini engelleyen, kod tarafından üretilen gerekçeler. */
  unmet: string[];
  log: LogEntry[];
  llmCalls: number;
}

export interface TaskInput { project: string; title: string; description: string }
export interface RunHooks { onUpdate: (run: AgentRun) => void; isCancelled: () => boolean }

export const MAX_STEPS = 3;
const MAX_REQUIREMENTS = 6;

/* ---------- Yardımcılar ---------- */

export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.7);
  return text.slice(0, head) + "\n[...kısaltıldı...]\n" + text.slice(text.length - (max - head));
}

function tokens(text: string, minLen: number): Set<string> {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).filter(t => t.length >= minLen));
}

/** Model çıktısındaki ilk dengeli JSON nesnesini bulup ayrıştırır (kod çiti ve gevezelik toleranslı). */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  if (start < 0) throw new Error("JSON bulunamadı");
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      const raw = cleaned.slice(start, i + 1).replace(/,\s*([}\]])/g, "$1");
      return JSON.parse(raw);
    }
  }
  throw new Error("JSON tamamlanmamış");
}

const asObj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? v as Record<string, unknown> : {});
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(x => String(x ?? "").trim()).filter(Boolean) : []);

/* ---------- Deterministik kalite kapıları ---------- */

const CHAT_OPENER = /^\s*(elbette|tabii|tabi ki|merhaba|selam|memnuniyetle|size nasıl|nasıl yardımcı|sure|certainly|of course|hello|hi\b)/i;
const AI_DISCLAIMER = /(yapay zeka (dil )?modeli olarak|bir yapay zeka|as an ai\b|as a language model)/i;
const EXECUTION_CLAIM = /(çalıştırdım|test ettim|derledim|build ettim|dosya(yı|ları)? (güncelledim|değiştirdim|oluşturdum|kaydettim)|değişiklik(leri)? (uyguladım|kaydettim|yaptım)|commit (ettim|yaptım)|testler (başarıyla )?geçti|tüm testler (başarılı|geçti)|\bi (ran|tested|compiled|committed)\b|tests? (have )?passed)/i;
const PLACEHOLDER = /(\bTODO\b|your code here|kodunuz(u)? buraya|buraya (kod|yaz)|implement (me|here)|^\s*(\/\/|#)?\s*\.\.\.\s*$)/im;
const INCOMPLETE_MARK = /TAMAMLANMADI\s*:/i;

export function codeBlocks(text: string): string[] {
  const out: string[] = [];
  const re = /```[\w+#.-]*\r?\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m[1]);
  return out;
}

export function stepProblems(output: string, relevance: Set<string>): string[] {
  const problems: string[] = [];
  const text = output.trim();
  if (text.length < 80) problems.push("Çıktı çok kısa (en az 80 karakter beklenir).");
  if (CHAT_OPENER.test(text)) problems.push("Sohbet kalıbıyla başlıyor; doğrudan çıktıyı yaz.");
  if (AI_DISCLAIMER.test(text)) problems.push("Genel 'yapay zeka olarak' ifadesi var; göreve odaklan.");
  if (EXECUTION_CLAIM.test(text)) problems.push("Çalıştırma/test/dosya değiştirme iddiası var; bunları yapamazsın, kullanıcıya yaptırılacak adım olarak yaz.");
  for (const block of codeBlocks(text)) {
    if (PLACEHOLDER.test(block)) { problems.push("Kodda yer tutucu (TODO, ...) var; tam kodu yaz."); break; }
  }
  const outTokens = tokens(text, 4);
  let overlap = 0;
  for (const t of relevance) if (outTokens.has(t)) overlap++;
  if (relevance.size >= 3 && overlap < 2) problems.push("Çıktı göreve ve gereksinimlere değinmiyor (genel cevap).");
  return problems;
}

/** Evidence, yanıtta gerçekten geçiyor mu? (kelime örtüşmesi; model parafraz yapsa da kabul eder) */
export function isGrounded(evidence: string, answer: string): boolean {
  const ev = tokens(evidence, 3);
  if (ev.size < 2) return false;
  const ans = tokens(answer, 3);
  let hit = 0;
  for (const t of ev) if (ans.has(t)) hit++;
  return hit / ev.size >= 0.6;
}

export interface CompletionVerdict { complete: boolean; unmet: string[] }

/** "Tamamlandı" kararı modele bırakılmaz; bu saf fonksiyon verir. */
export function evaluateCompletion(run: Pick<AgentRun, "analysis" | "steps" | "final" | "checks">): CompletionVerdict {
  const unmet: string[] = [];
  const a = run.analysis;
  if (!a || !a.requirements.length) unmet.push("Görev analizi veya gereksinim listesi yok.");
  if (!run.steps.length || run.steps.some(s => s.status !== "done")) unmet.push("Planlanan adımların hepsi tamamlanmadı.");
  if (run.steps.some(s => INCOMPLETE_MARK.test(s.output))) unmet.push("Model kendi çıktısında 'TAMAMLANMADI' işaretledi.");
  if (INCOMPLETE_MARK.test(run.final)) unmet.push("Nihai çıktıda 'TAMAMLANMADI' işareti var.");
  if (EXECUTION_CLAIM.test(run.final)) unmet.push("Çıktı, yapılamayacak bir işi (çalıştırma/test/dosya değişikliği) yapmış gibi gösteriyor.");
  if (a) {
    for (const req of a.requirements) {
      const check = run.checks.find(c => c.requirement === req);
      if (!check) unmet.push(`Doğrulanmadı: ${req}`);
      else if (!check.met) unmet.push(`Karşılanmadı: ${req}`);
      else if (!check.grounded) unmet.push(`Kanıtı çözümde bulunamadı: ${req}`);
    }
    if (a.needsCode) {
      const real = codeBlocks(run.final).filter(b => b.split(/\r?\n/).filter(l => l.trim()).length >= 3);
      if (!real.length) unmet.push("Kod gerekiyordu ama çıktıda gerçek bir kod bloğu yok.");
      if (codeBlocks(run.final).some(b => PLACEHOLDER.test(b))) unmet.push("Kodda yer tutucu (TODO, ...) kaldı.");
    }
  }
  return { complete: unmet.length === 0, unmet };
}

/* ---------- Ana akış ---------- */

class Cancelled extends Error {}

export async function runEngineerTask(llm: LlmCall, input: TaskInput, hooks: RunHooks): Promise<AgentRun> {
  const run: AgentRun = { phase: "analyze", outcome: "running", analysis: null, steps: [], final: "", checks: [], unmet: [], log: [], llmCalls: 0 };
  const push = () => hooks.onUpdate(structuredClone(run));
  const log = (level: LogEntry["level"], text: string) => { run.log.push({ at: Date.now(), level, text }); push(); };

  const call = async (prompt: string, json: boolean, maxTokens: number): Promise<string> => {
    if (hooks.isCancelled()) throw new Cancelled();
    run.llmCalls++;
    const text = await llm({ system: ENGINEER_SYSTEM, prompt, json, maxTokens });
    if (hooks.isCancelled()) throw new Cancelled();
    return text;
  };

  /** Geçersiz JSON/şemada bir kez, hatayı modele söyleyerek yeniden dener. */
  async function callJson<T>(label: string, prompt: string, validate: (v: unknown) => T | string, maxTokens = 600): Promise<T | null> {
    let reason = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const p = attempt === 0 ? prompt : `${prompt}\n\nÖNCEKİ CEVABIN GEÇERSİZDİ (${reason}). Yalnızca istenen şemada JSON döndür.`;
      const raw = await call(p, true, maxTokens);
      try {
        const result = validate(extractJson(raw));
        if (typeof result !== "string") return result;
        reason = result;
      } catch (e) { reason = e instanceof Error ? e.message : "ayrıştırılamadı"; }
      log("warn", `${label}: geçersiz yanıt (${reason})${attempt === 0 ? ", yeniden deneniyor" : ""}.`);
    }
    return null;
  }

  try {
    /* 1) Analiz */
    log("info", "Görev analiz ediliyor.");
    const analysis = await callJson<Analysis>("Analiz", ANALYZE_PROMPT(input.project, input.title, clip(input.description, 1800)), v => {
      const o = asObj(v);
      const requirements = [...new Set(strList(o.requirements).filter(r => r.length >= 8))].slice(0, MAX_REQUIREMENTS);
      if (requirements.length < 1) return "requirements boş veya çok kısa";
      const type = ["code", "review", "research", "other"].includes(String(o.task_type)) ? String(o.task_type) as Analysis["taskType"] : "other";
      return { summary: String(o.summary ?? "").trim() || input.title, taskType: type, needsCode: o.needs_code === true || type === "code", requirements, unknowns: strList(o.unknowns).slice(0, 5) };
    });
    if (!analysis) { run.outcome = "failed"; run.unmet = ["Model görevi yapılandırılmış biçimde analiz edemedi."]; log("error", run.unmet[0]); run.phase = "done"; push(); return run; }
    run.analysis = analysis; push();

    /* 2) Plan */
    run.phase = "plan"; log("info", "Plan hazırlanıyor.");
    let plan = await callJson<Array<{ title: string; deliverable: string }>>("Plan", PLAN_PROMPT(analysis.summary, analysis.requirements), v => {
      const steps = (Array.isArray(asObj(v).steps) ? asObj(v).steps as unknown[] : []).map(asObj)
        .map(s => ({ title: String(s.title ?? "").trim(), deliverable: String(s.deliverable ?? "").trim() }))
        .filter(s => s.title);
      return steps.length >= 1 ? steps.slice(0, MAX_STEPS) : "steps boş";
    });
    if (!plan) {
      log("warn", "Plan modelden alınamadı; varsayılan 2 adımlı plan kullanılıyor.");
      plan = [
        { title: "Gereksinimleri çöz", deliverable: "Her gereksinim için nasıl karşılanacağının somut açıklaması" },
        { title: "Nihai çözümü yaz", deliverable: analysis.needsCode ? "Tüm gereksinimleri karşılayan tam kod" : "Tüm gereksinimleri karşılayan nihai çözüm" }
      ];
    }
    run.steps = plan.map(p => ({ ...p, status: "pending", output: "", attempts: 0, problems: [] }));
    push();

    /* 3) Uygulama */
    run.phase = "execute";
    const relevance = tokens([input.title, input.description, ...analysis.requirements].join(" "), 4);
    for (let i = 0; i < run.steps.length; i++) {
      const step = run.steps[i];
      step.status = "running"; log("info", `Adım ${i + 1}/${run.steps.length}: ${step.title}`);
      let feedback: string | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        step.attempts++;
        const prompt = STEP_PROMPT({
          project: input.project, title: input.title, description: clip(input.description, 1500),
          requirements: analysis.requirements, plan: run.steps.map(s => s.title),
          previous: run.steps.slice(Math.max(0, i - 2), i).map(s => ({ title: s.title, output: clip(s.output, 1100) })),
          index: i, stepTitle: step.title, deliverable: step.deliverable,
          isLast: i === run.steps.length - 1, needsCode: analysis.needsCode, feedback
        });
        const output = (await call(prompt, false, 900)).trim();
        const problems = stepProblems(output, relevance);
        step.output = output; step.problems = problems;
        if (!problems.length) { step.status = "done"; break; }
        log("warn", `Adım ${i + 1} kalite kapısına takıldı: ${problems.join(" ")}`);
        feedback = problems.map(p => "- " + p).join("\n");
        if (attempt === 1) step.status = "failed";
      }
      push();
      if (step.status === "failed") break; // başarısız adımın üstüne inşa etme
    }

    run.final = run.steps.filter(s => s.status === "done").map(s => `## ${s.title}\n\n${s.output}`).join("\n\n");

    /* 4) Doğrulama (+ en fazla bir revizyon turu) */
    const verify = async () => {
      run.phase = "verify"; log("info", "Çözüm gereksinimlere karşı doğrulanıyor.");
      const answer = clip(run.final, 5000);
      const result = await callJson<Array<{ id: number; met: boolean; evidence: string }>>("Doğrulama", VERIFY_PROMPT(analysis.requirements, answer), v => {
        const arr = Array.isArray(asObj(v).checks) ? asObj(v).checks as unknown[] : [];
        const rows = arr.map(asObj).map(c => ({ id: Number(c.id), met: c.met === true, evidence: String(c.evidence ?? "").trim() })).filter(c => Number.isInteger(c.id));
        return rows.length ? rows : "checks boş";
      }, 700);
      run.checks = analysis.requirements.map((requirement, idx) => {
        const row = result?.find(r => r.id === idx);
        return { requirement, met: row?.met === true, evidence: row?.evidence ?? "", grounded: row ? isGrounded(row.evidence, run.final) : false };
      });
      if (!result) log("warn", "Doğrulama yanıtı alınamadı; gereksinimler doğrulanmamış sayılıyor.");
      push();
    };

    if (run.steps.every(s => s.status === "done")) {
      await verify();
      let verdict = evaluateCompletion(run);
      const fixable = verdict.unmet.filter(u => /^(Karşılanmadı|Kanıtı|Doğrulanmadı|Kod gerekiyordu|Kodda yer)/.test(u));
      if (!verdict.complete && fixable.length) {
        run.phase = "revise"; log("info", "Eksikler için tek bir düzeltme turu çalıştırılıyor.");
        const extra = (await call(REVISE_PROMPT(input.project, input.title, verdict.unmet, clip(run.final, 4000)), false, 900)).trim();
        const problems = stepProblems(extra, relevance);
        if (problems.length) log("warn", `Düzeltme çıktısı reddedildi: ${problems.join(" ")}`);
        else { run.final += `\n\n## Düzeltme\n\n${extra}`; push(); await verify(); }
        verdict = evaluateCompletion(run);
      }
      run.unmet = verdict.unmet;
      run.outcome = verdict.complete ? "completed" : "needs-review";
    } else {
      run.unmet = evaluateCompletion(run).unmet;
      run.outcome = "needs-review";
    }
    run.phase = "done";
    log(run.outcome === "completed" ? "info" : "warn", run.outcome === "completed" ? "Tüm kontroller geçti." : `İnceleme gerekli: ${run.unmet.length} sorun.`);
    return run;
  } catch (error) {
    run.phase = "done";
    if (error instanceof Cancelled) { run.outcome = "cancelled"; run.unmet = ["Kullanıcı iptal etti."]; log("warn", "Görev iptal edildi."); }
    else { run.outcome = "failed"; run.unmet = [error instanceof Error ? error.message : String(error)]; log("error", run.unmet[0]); }
    return run;
  }
}
