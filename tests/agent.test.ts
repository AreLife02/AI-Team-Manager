import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KeyStore } from "../electron/core/keystore";
import { ProviderManager } from "../electron/core/manager";
import { createQwenLlm, qwenModelName } from "../electron/core/qwen";
import { TaskService, TaskStore, type TaskRecord } from "../electron/core/tasks";
import { evaluateCompletion, extractJson, isGrounded, stepProblems } from "../electron/core/agent";
import { ENGINEER_SYSTEM } from "../electron/core/roles";

/* ---- Sahte Ollama: /api/chat isteklerini aşamaya göre senaryolu yanıtlar ---- */
type ChatBody = { model: string; messages: Array<{ role: string; content: string }>; format?: string; options?: Record<string, unknown> };
type Phase = "analyze" | "plan" | "step" | "verify" | "revise";
let server: http.Server;
let port = 0;
const calls: Array<{ phase: Phase; body: ChatBody }> = [];
let script: (phase: Phase, body: ChatBody, n: number) => string = () => "";
const phaseCount: Record<string, number> = {};

const phaseOf = (user: string): Phase =>
  user.includes('"task_type"') ? "analyze" : user.includes('"steps"') ? "plan" : user.includes('"checks"') ? "verify" : user.startsWith("PROJE:") && user.includes("EKSİK veya yetersiz") ? "revise" : "step";

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", c => (raw += c));
    req.on("end", () => {
      const send = (obj: unknown) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
      if (req.url?.startsWith("/api/tags")) return send({ models: [{ name: "qwen2.5:3b", size: 1 }] });
      if (req.url?.startsWith("/api/chat")) {
        const body = JSON.parse(raw) as ChatBody;
        const user = body.messages.find(m => m.role === "user")!.content;
        const phase = phaseOf(user);
        phaseCount[phase] = (phaseCount[phase] ?? 0) + 1;
        calls.push({ phase, body });
        return send({ message: { role: "assistant", content: script(phase, body, phaseCount[phase]) } });
      }
      res.writeHead(404); res.end();
    });
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
});
after(() => server.close());
beforeEach(() => { calls.length = 0; for (const k of Object.keys(phaseCount)) delete phaseCount[k]; });

const TASK = {
  project: "MC Auto Base Finder",
  title: "Chunk tarama önbelleği ekle",
  description: "ScanCache sınıfı yaz: aynı chunk koordinatı tekrar taranmasın, en fazla 512 kayıt tutsun ve en eski kaydı atsın."
};
const REQS = ["Aynı chunk koordinatı ikinci kez taranmamalı", "Önbellek en fazla 512 kayıt tutmalı", "Dolunca en eski kayıt atılmalı"];
const CODE = "```java\npublic class ScanCache {\n  private final java.util.LinkedHashMap<Long, Boolean> map = new java.util.LinkedHashMap<>();\n  public boolean seen(long chunk) { return map.containsKey(chunk); }\n}\n```";

const goodScript = (phase: Phase): string => {
  if (phase === "analyze") return JSON.stringify({ summary: "ScanCache önbelleği", task_type: "code", needs_code: true, requirements: REQS, unknowns: [] });
  if (phase === "plan") return JSON.stringify({ steps: [{ title: "Veri yapısını seç", deliverable: "LinkedHashMap tasarımı" }, { title: "ScanCache sınıfını yaz", deliverable: "Tam Java kodu" }] });
  if (phase === "verify") return JSON.stringify({ checks: REQS.map((r, id) => ({ id, met: true, evidence: r })) });
  if (phase === "revise") return "Ek açıklama: ScanCache için en eski kayıt atılır.";
  return `ScanCache için LinkedHashMap kullan; aynı chunk koordinatı tekrar taranmaz, 512 kayıt sınırı ve en eski kaydı atma bu yapıyla sağlanır.\n\n${CODE}`;
};
// good step output must also mention requirement text so grounding passes
const goodWithReqs = (phase: Phase): string =>
  phase === "step" ? `Aynı chunk koordinatı ikinci kez taranmamalı. Önbellek en fazla 512 kayıt tutmalı. Dolunca en eski kayıt atılmalı. ScanCache için LinkedHashMap kullan.\n\n${CODE}` : goodScript(phase);

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atm-agent-"));
  const keys = new KeyStore(path.join(dir, "k.json"), { isAvailable: () => true, encrypt: s => Buffer.from(s), decrypt: b => b.toString() });
  const manager = new ProviderManager(keys, { baseUrlOverrides: { ollama: `http://127.0.0.1:${port}` }, timeoutMs: 5000 });
  const events: TaskRecord[] = [];
  const service = new TaskService({
    store: new TaskStore(path.join(dir, "tasks.json")),
    llm: createQwenLlm(manager),
    modelName: () => qwenModelName(manager),
    emit: t => events.push(t)
  });
  return { dir, manager, service, events };
}

async function runTask(service: TaskService, manager: ProviderManager) {
  await manager.refresh("ollama");
  const created = service.create(TASK);
  service.start(created.id);
  await service.whenFinished(created.id);
  return service.list().find(t => t.id === created.id)!;
}

/* ---- Görev yöneticisi → Qwen iletişimi ---- */
test("görev, rol sistem promptuyla ve görev metniyle gerçekten Qwen'e ulaşır", async () => {
  script = goodWithReqs;
  const { service, manager } = setup();
  await runTask(service, manager);
  assert.ok(calls.length >= 4);
  for (const c of calls) {
    assert.equal(c.body.model, "qwen2.5:3b");
    assert.equal(c.body.messages[0].role, "system");
    assert.equal(c.body.messages[0].content, ENGINEER_SYSTEM);
    assert.match(c.body.messages[0].content, /Sohbet botu DEĞİLSİN/);
  }
  const analyze = calls.find(c => c.phase === "analyze")!;
  assert.equal(analyze.body.format, "json");
  assert.match(analyze.body.messages[1].content, /MC Auto Base Finder/);
  assert.match(analyze.body.messages[1].content, /ScanCache sınıfı yaz/);
  const stepCall = calls.find(c => c.phase === "step")!;
  assert.match(stepCall.body.messages[1].content, /512 kayıt/);
  assert.equal(stepCall.body.options?.num_ctx, 4096);
});

test("tüm kapılar geçince görev 'completed' olur ve ilerleme olayları yayılır", async () => {
  script = goodWithReqs;
  const { service, manager, events } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "completed", JSON.stringify(t.run?.unmet));
  assert.equal(t.run!.steps.length, 2);
  assert.ok(t.run!.steps.every(s => s.status === "done"));
  assert.ok(t.run!.checks.every(c => c.met && c.grounded));
  assert.ok(t.run!.final.includes("class ScanCache"));
  assert.ok(events.some(e => e.status === "running" && e.run?.phase === "execute"));
  assert.equal(events.at(-1)!.status, "completed");
});

test("durum kalıcıdır: yeni TaskStore aynı görevi geri yükler", async () => {
  script = goodWithReqs;
  const { service, manager, dir } = setup();
  const t = await runTask(service, manager);
  const reopened = new TaskStore(path.join(dir, "tasks.json"));
  assert.equal(reopened.get(t.id)?.status, "completed");
  assert.equal(reopened.get(t.id)?.run?.steps.length, 2);
});

/* ---- Tamamlanmadan "tamamlandı" demesini engelleme ---- */
test("doğrulayıcı gereksinimi karşılanmadı derse görev completed OLMAZ", async () => {
  script = (phase, body, n) => phase === "verify"
    ? JSON.stringify({ checks: REQS.map((r, id) => ({ id, met: id !== 2, evidence: id !== 2 ? r : "" })) })
    : goodWithReqs(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "needs-review");
  assert.ok(t.run!.unmet.some(u => u.startsWith("Karşılanmadı") && u.includes("en eski")));
  assert.ok(calls.some(c => c.phase === "revise"), "tek düzeltme turu denenmeli");
  assert.equal(calls.filter(c => c.phase === "revise").length, 1);
});

test("model kanıt uydurursa (çözümde olmayan alıntı) gereksinim doğrulanmış sayılmaz", async () => {
  script = phase => phase === "verify"
    ? JSON.stringify({ checks: REQS.map((_, id) => ({ id, met: true, evidence: "tamamen alakasız uydurma alıntı metni burada" })) })
    : goodWithReqs(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "needs-review");
  assert.ok(t.run!.unmet.some(u => u.startsWith("Kanıtı çözümde bulunamadı")));
});

test("çalıştırdım/test ettim iddiası kalite kapısında reddedilir; ısrar ederse tamamlanmaz", async () => {
  script = phase => phase === "step" ? `Kodu çalıştırdım ve tüm testler geçti. ScanCache chunk 512 kayıt en eski kayıt.\n\n${CODE}` : goodScript(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "needs-review");
  assert.equal(t.run!.steps[0].status, "failed");
  assert.equal(t.run!.steps[0].attempts, 2);
  assert.ok(t.run!.steps[0].problems.some(p => /iddia/.test(p)));
  assert.equal(calls.filter(c => c.phase === "verify").length, 0, "başarısız adımın üstüne doğrulama yapılmaz");
});

test("genel sohbet cevabı reddedilir, geri bildirimle yeniden denenir ve düzelirse devam eder", async () => {
  script = (phase, _b, n) => phase === "step" && n === 1
    ? "Elbette! Size nasıl yardımcı olabilirim? Yazılım geliştirme çok geniş bir alandır ve birçok farklı yaklaşım vardır."
    : goodWithReqs(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "completed");
  assert.equal(t.run!.steps[0].attempts, 2);
  const retry = calls.filter(c => c.phase === "step")[1];
  assert.match(retry.body.messages[1].content, /ÖNCEKİ DENEMENDEKİ SORUNLAR/);
  assert.match(retry.body.messages[1].content, /Sohbet kalıbıyla/);
});

test("kod gerekiyorsa ve çıktıda kod bloğu yoksa completed olmaz", async () => {
  script = phase => phase === "step" ? "Aynı chunk koordinatı ikinci kez taranmamalı ve önbellek en fazla 512 kayıt tutmalı; dolunca en eski kayıt atılmalı. LinkedHashMap kullanılabilir." : goodScript(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "needs-review");
  assert.ok(t.run!.unmet.some(u => /gerçek bir kod bloğu yok/.test(u)));
});

test("kod bloğunda TODO/yer tutucu varsa completed olmaz", async () => {
  const stub = "```java\npublic class ScanCache {\n  // TODO implement\n  void x() {}\n}\n```";
  script = phase => phase === "step" ? `Aynı chunk koordinatı 512 kayıt en eski kayıt ScanCache.\n${stub}` : goodScript(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.notEqual(t.status, "completed");
});

test("model 'TAMAMLANMADI' derse görev completed olmaz", async () => {
  script = phase => phase === "step" ? goodWithReqs("step") + "\nTAMAMLANMADI: Chunk API'sini bilmiyorum." : goodScript(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "needs-review");
  assert.ok(t.run!.unmet.some(u => /TAMAMLANMADI/.test(u)));
});

/* ---- Bozuk JSON, hata ve iptal ---- */
test("bozuk JSON bir kez yeniden denenir; hata mesajı modele iletilir", async () => {
  script = (phase, _b, n) => phase === "analyze" && n === 1 ? "bence şöyle yapılmalı {bozuk" : goodWithReqs(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "completed");
  const analyzeCalls = calls.filter(c => c.phase === "analyze");
  assert.equal(analyzeCalls.length, 2);
  assert.match(analyzeCalls[1].body.messages[1].content, /ÖNCEKİ CEVABIN GEÇERSİZDİ/);
});

test("analiz iki kez geçersizse görev 'failed' olur (uydurma plan yok)", async () => {
  script = phase => phase === "analyze" ? "json değil" : goodWithReqs(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.status, "failed");
  assert.equal(calls.filter(c => c.phase === "step").length, 0);
});

test("plan alınamazsa varsayılan plan kullanılır ve bu günlükte belirtilir", async () => {
  script = phase => phase === "plan" ? "plan yok" : goodWithReqs(phase);
  const { service, manager } = setup();
  const t = await runTask(service, manager);
  assert.equal(t.run!.steps.length, 2);
  assert.ok(t.run!.log.some(l => /varsayılan/.test(l.text)));
});

test("Ollama bağlı değilse görev başlatılmaz ve 'çalışıyor' görünmez", async () => {
  const { service, manager } = setup();
  const offline = new ProviderManager(new KeyStore(path.join(os.tmpdir(), "x-" + Date.now() + ".json"), { isAvailable: () => true, encrypt: s => Buffer.from(s), decrypt: b => b.toString() }), { baseUrlOverrides: { ollama: "http://127.0.0.1:1" }, timeoutMs: 800 });
  await offline.refresh("ollama");
  assert.equal(qwenModelName(offline), null);
  const svc = new TaskService({ store: new TaskStore(path.join(os.tmpdir(), "t-" + Date.now() + ".json")), llm: createQwenLlm(offline), modelName: () => qwenModelName(offline), emit: () => {} });
  const t = svc.create(TASK);
  assert.throws(() => svc.start(t.id), /bağlı değil/);
  assert.equal(svc.list()[0].status, "queued");
  void service; void manager;
});

test("iptal edilen görev 'cancelled' olur ve sonraki aşamalar çağrılmaz", async () => {
  let svc!: TaskService; let id = "";
  script = phase => { if (phase === "analyze") svc.cancel(id); return goodWithReqs(phase); };
  const ctx = setup();
  svc = ctx.service;
  await ctx.manager.refresh("ollama");
  id = svc.create(TASK).id;
  svc.start(id);
  await svc.whenFinished(id);
  const t = svc.list()[0];
  assert.equal(t.status, "cancelled");
  assert.equal(calls.filter(c => c.phase !== "analyze").length, 0);
});

test("aynı anda ikinci görev başlatılamaz; kısa açıklama reddedilir", async () => {
  script = goodWithReqs;
  const { service, manager } = setup();
  await manager.refresh("ollama");
  const a = service.create(TASK), b = service.create({ ...TASK, title: "İkinci" });
  service.start(a.id);
  assert.throws(() => service.start(b.id), /tek görev/);
  await service.whenFinished(a.id);
  assert.throws(() => service.create({ project: "", title: "x", description: "kısa" }), /çok kısa/);
  assert.throws(() => service.create({ project: "", title: " ", description: "yeterince uzun bir açıklama" }), /başlığı/);
});

test("uygulama görev sürerken kapanırsa açılışta sahte 'running' kalmaz", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atm-crash-"));
  const file = path.join(dir, "tasks.json");
  const store = new TaskStore(file);
  const t = store.add(TASK);
  store.patch(t.id, { status: "running" });
  assert.equal(new TaskStore(file).get(t.id)?.status, "failed");
});

/* ---- Saf yardımcılar ---- */
test("extractJson kod çiti, gevezelik ve sondaki virgülü tolere eder", () => {
  assert.deepEqual(extractJson('Tabii:\n```json\n{"a": [1,2,], "b": "}"}\n```'), { a: [1, 2], b: "}" });
  assert.throws(() => extractJson("{yarım"));
});

test("stepProblems ve isGrounded beklenen şekilde çalışır", () => {
  const rel = new Set(["chunk", "önbellek", "512", "kayıt"].filter(t => t.length >= 4));
  assert.ok(stepProblems("kısa", rel).length > 0);
  assert.deepEqual(stepProblems("Chunk önbellek yapısı için LinkedHashMap kullanılır; en fazla 512 kayıt tutulur ve her kayıt için erişim sırası korunur, böylece eski chunk atılır.", rel), []);
  assert.ok(isGrounded("en fazla 512 kayıt tutmalı", "Önbellek en fazla 512 kayıt tutmalı."));
  assert.ok(!isGrounded("alakasız uydurma alıntı metni", "Önbellek en fazla 512 kayıt tutmalı."));
  assert.ok(!evaluateCompletion({ analysis: null, steps: [], final: "", checks: [] }).complete);
});
