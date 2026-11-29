import fs from "node:fs";
import path from "node:path";
import type { ProviderId } from "./types";

/** Electron'un safeStorage (Windows'ta DPAPI) arayüzü; testlerde sahtesi verilir. */
export interface SecretCipher {
  isAvailable(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

interface StoreFile {
  version: 1;
  keys: Partial<Record<ProviderId, string>>;      // base64(şifreli)
  models: Partial<Record<ProviderId, string>>;    // seçili modeller (gizli değil)
}

/**
 * API anahtarlarını yalnızca işletim sistemi şifrelemesiyle diske yazar.
 * Şifreleme kullanılamıyorsa anahtarı düz metin olarak ASLA kaydetmez.
 */
export class KeyStore {
  private data: StoreFile = { version: 1, keys: {}, models: {} };

  constructor(private readonly file: string, private readonly cipher: SecretCipher) {
    this.load();
  }

  private load(): void {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<StoreFile>;
      this.data = { version: 1, keys: parsed.keys ?? {}, models: parsed.models ?? {} };
    } catch { /* dosya yok veya bozuk: boş başla */ }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  encryptionAvailable(): boolean { return this.cipher.isAvailable(); }

  hasKey(id: ProviderId): boolean { return Boolean(this.data.keys[id]); }

  getKey(id: ProviderId): string | null {
    const stored = this.data.keys[id];
    if (!stored || !this.cipher.isAvailable()) return null;
    try { return this.cipher.decrypt(Buffer.from(stored, "base64")); }
    catch { return null; }
  }

  setKey(id: ProviderId, key: string): void {
    const trimmed = key.trim();
    if (!trimmed) throw new Error("API anahtarı boş olamaz.");
    if (!this.cipher.isAvailable()) {
      throw new Error("İşletim sistemi şifrelemesi kullanılamıyor; güvenlik nedeniyle anahtar kaydedilmedi.");
    }
    this.data.keys[id] = this.cipher.encrypt(trimmed).toString("base64");
    this.save();
  }

  clearKey(id: ProviderId): void {
    delete this.data.keys[id];
    this.save();
  }

  getModel(id: ProviderId): string | null { return this.data.models[id] ?? null; }

  setModel(id: ProviderId, model: string): void {
    this.data.models[id] = model;
    this.save();
  }
}
