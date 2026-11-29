import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KeyStore, type SecretCipher } from "../electron/core/keystore";
import { ProviderManager } from "../electron/core/manager";
import { ProviderError, type ProviderId } from "../electron/core/types";

const GOOD_KEY = "sk-test-good";
let server: http.Server;
let port = 0;
const seen: Array<{ url: string; headers: http.IncomingHttpHeaders; body: string }> = [];

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", c => (body += c));
    req.on("end", () => {
      seen.push({ url: req.url ?? "", headers: req.headers, body });
      const url = req.url ?? "";
      const send = (code: number, obj: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
      const authed = req.headers["x-api-key"] === GOOD_KEY || req.headers["authorization"] === `Bearer ${GOOD_KEY}` || req.headers["x-goog-api-key"] === GOOD_KEY;

      if (url.startsWith("/ollama/api/tags")) return send(200, { models: [{ name: "qwen2.5:3b", size: 1 }] });
      if (url.startsWith("/ollama/api/chat")) return send(200, { message: { role: "assistant", content: "merhaba-ollama" } });
      if (url.startsWith("/ollama-empty/api/tags")) return send(200, { models: [] });
      if (url.startsWith("/limited/")) return send(429, { error: "rate" });

      if (!authed) return send(401, { error: "bad key" });
      if (url.startsWith("/anthropic/v1/models")) return send(200, { data: [{ id: "claude-haiku-x" }, { id: "claude-sonnet-x" }] });
      if (url.startsWith("/anthropic/v1/messages")) return send(200, { content: [{ type: "text", text: "merhaba-claude" }] });
      if (url.startsWith("/openai/models")) return send(200, { data: [{ id: "text-embedding-3" }, { id: "gpt-test" }, { id: "gpt-4o-audio-preview" }] });
      if (url.startsWith("/openai/chat/completions")) return send(200, { choices: [{ message: { content: "merhaba-gpt" } }] });
      if (url.startsWith("/deepseek/models")) return send(200, { data: [{ id: "deepseek-reasoner" }, { id: "deepseek-chat" }] });
      if (url.startsWith("/deepseek/chat/completions")) return send(200, { choices: [{ message: { content: "merhaba-deepseek" } }] });
      if (url.startsWith("/gemini/models?")) return send(200, { models: [{ name: "models/embed-1", supportedGenerationMethods: ["embedContent"] }, { name: "models/gemini-flash-x", supportedGenerationMethods: ["generateContent"] }] });
      if (url.startsWith("/gemini/models/gemini-flash-x:generateContent")) return send(200, { candidates: [{ content: { parts: [{ text: "merhaba-gemini" }] } }] });
      send(404, { error: "not found" });
    });
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
});

after(() => server.close());

const fakeCipher = (available = true): SecretCipher => ({
  isAvailable: () => available,
  encrypt: s => Buffer.from([...Buffer.from(s)].map(b => b ^ 0x5a)),
  decrypt: b => Buffer.from([...b].map(x => x ^ 0x5a)).toString()
});

function setup(cipher = fakeCipher(), overrides: Partial<Record<ProviderId, string>> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atm-"));
  const file = path.join(dir, "keys.json");
  const store = new KeyStore(file, cipher);
  const base = `http://127.0.0.1:${port}`;
  const manager = new ProviderManager(store, {
    baseUrlOverrides: { ollama: `${base}/ollama`, anthropic: `${base}/anthropic`, openai: `${base}/openai`, gemini: `${base}/gemini`, deepseek: `${base}/deepseek`, ...overrides },
    timeoutMs: 3000
  });
  return { manager, store, file };
}

test("anahtarı olmayan sağlayıcılar bağlı gösterilmez", async () => {
  const { manager } = setup();
  const all = await manager.refreshAll();
  for (const id of ["anthropic", "openai", "gemini", "deepseek"] as const) {
    const s = all.find(p => p.id === id)!;
    assert.equal(s.state, "no-key");
    assert.equal(s.hasKey, false);
    assert.deepEqual(s.models, []);
  }
  assert.equal(all.find(p => p.id === "ollama")!.state, "connected");
});

test("anahtar kaydedilince gerçek istekle doğrulanır ve model seçilir", async () => {
  const { manager } = setup();
  const a = await manager.setKey("anthropic", GOOD_KEY);
  assert.equal(a.state, "connected");
  assert.equal(a.selectedModel, "claude-sonnet-x");
  const o = await manager.setKey("openai", GOOD_KEY);
  assert.deepEqual(o.models, ["gpt-test"]);
  const g = await manager.setKey("gemini", GOOD_KEY);
  assert.deepEqual(g.models, ["gemini-flash-x"]);
  const d = await manager.setKey("deepseek", GOOD_KEY);
  assert.equal(d.selectedModel, "deepseek-chat");
});

test("yanlış anahtar invalid-key olarak raporlanır", async () => {
  const { manager } = setup();
  const s = await manager.setKey("anthropic", "yanlis");
  assert.equal(s.state, "invalid-key");
  assert.equal(s.selectedModel, null);
  await assert.rejects(() => manager.generate({ provider: "anthropic", prompt: "x" }), (e: unknown) => e instanceof ProviderError && e.kind === "invalid-key");
});

test("ulaşılamayan sunucu unreachable, 429 error olur", async () => {
  const { manager } = setup(fakeCipher(), { ollama: "http://127.0.0.1:1", deepseek: `http://127.0.0.1:${port}/limited` });
  assert.equal((await manager.refresh("ollama")).state, "unreachable");
  await manager.setKey("deepseek", GOOD_KEY);
  assert.equal((await manager.refresh("deepseek")).state, "error");
});

test("her sağlayıcı için üretim isteği doğru biçimde gider ve yanıt okunur", async () => {
  const { manager } = setup();
  await manager.refresh("ollama");
  for (const id of ["anthropic", "openai", "gemini", "deepseek"] as const) await manager.setKey(id, GOOD_KEY);
  const expected: Record<string, string> = { ollama: "merhaba-ollama", anthropic: "merhaba-claude", openai: "merhaba-gpt", gemini: "merhaba-gemini", deepseek: "merhaba-deepseek" };
  for (const id of Object.keys(expected) as ProviderId[]) {
    const r = await manager.generate({ provider: id, prompt: "selam", system: "sistem" });
    assert.equal(r.text, expected[id], id);
  }
  const anth = seen.filter(s => s.url.startsWith("/anthropic/v1/messages")).at(-1)!;
  assert.equal(anth.headers["anthropic-version"], "2023-06-01");
  assert.deepEqual(JSON.parse(anth.body).messages, [{ role: "user", content: "selam" }]);
  assert.equal(JSON.parse(anth.body).system, "sistem");
});

test("anahtarsız sağlayıcıya istek gönderilmez", async () => {
  const { manager } = setup();
  const before = seen.length;
  await assert.rejects(() => manager.generate({ provider: "gemini", prompt: "x" }), (e: unknown) => e instanceof ProviderError && e.kind === "no-key");
  assert.equal(seen.length, before);
});

test("anahtar diskte düz metin olarak saklanmaz ve yeniden açılınca okunur", async () => {
  const { store, file } = setup();
  store.setKey("openai", GOOD_KEY);
  assert.ok(!fs.readFileSync(file, "utf8").includes(GOOD_KEY));
  const reopened = new KeyStore(file, fakeCipher());
  assert.equal(reopened.getKey("openai"), GOOD_KEY);
  reopened.clearKey("openai");
  assert.equal(reopened.hasKey("openai"), false);
});

test("şifreleme kullanılamıyorsa anahtar kaydedilmez", () => {
  const { store, file } = setup(fakeCipher(false));
  assert.throws(() => store.setKey("openai", GOOD_KEY), /şifreleme/i);
  assert.equal(fs.existsSync(file), false);
});

test("model seçimi kalıcıdır ve listede olmayan model reddedilir", async () => {
  const { manager, store, file } = setup();
  await manager.setKey("deepseek", GOOD_KEY);
  manager.setModel("deepseek", "deepseek-reasoner");
  assert.equal(new KeyStore(file, fakeCipher()).getModel("deepseek"), "deepseek-reasoner");
  assert.equal(store.getModel("deepseek"), "deepseek-reasoner");
  assert.throws(() => manager.setModel("deepseek", "uydurma"), /listesinde yok/);
});
