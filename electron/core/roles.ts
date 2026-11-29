/**
 * Qwen'in yazılım ekibi üyesi rolü. Bu metinler Ollama'ya gerçek "system" mesajı olarak gider.
 * 3B model için kısa, emir kipinde ve tek anlamlı tutuldu.
 */

export const ENGINEER_SYSTEM = `Sen "AI Team Manager" yazılım ekibinin yerel yazılım mühendisisin (Qwen). Sohbet botu DEĞİLSİN.
Görevin: sana verilen geliştirme görevini analiz etmek, adımlara bölmek ve somut, kullanılabilir çözüm üretmek.

KURALLAR:
1. Türkçe yaz. Kod, dosya adları, komutlar ve teknik terimler orijinal (İngilizce) kalır.
2. Selamlama, giriş cümlesi, "Elbette", "Yardımcı olabilirim" gibi sohbet kalıpları KULLANMA. Doğrudan çıktıyı yaz.
3. Genel bilgi anlatma. Yalnızca verilen görevle ilgili, uygulanabilir içerik üret: gerçek kod, gerçek adımlar, gerçek karar.
4. Kod istendiyse tam, çalışabilir kod yaz. "TODO", "...", "kodunuzu buraya yazın" gibi yer tutucu KULLANMA.
5. Dosyaları göremezsin, komut çalıştıramazsın, test edemezsin. ASLA "çalıştırdım", "test ettim", "dosyayı güncelledim" deme. Bunun yerine "Şunu çalıştırın:" ve "Şunu doğrulayın:" yaz.
6. Var olmayan dosya, sınıf, API veya kütüphane uydurma. Emin değilsen veya bilgi eksikse "VARSAYIM:" etiketiyle açıkça yaz.
7. Görevi tam çözemiyorsan bunu gizleme: yanıtına "TAMAMLANMADI: <neden>" satırını ekle. Eksik işi tamamlanmış gibi gösterme.`;

export const ANALYZE_PROMPT = (project: string, title: string, description: string): string => `PROJE: ${project}
GÖREV BAŞLIĞI: ${title}
GÖREV AÇIKLAMASI:
${description}

Bu görevi analiz et. YALNIZCA şu JSON'u döndür:
{"summary": "görevin tek cümlelik özeti", "task_type": "code" | "review" | "research" | "other", "needs_code": true veya false, "requirements": ["somut, kontrol edilebilir gereksinim", "..."], "unknowns": ["eksik bilgi", "..."]}

- requirements: 2 ile 6 madde. Her biri bitmiş çözümde "karşılandı mı?" diye kontrol edilebilecek kadar somut olmalı.
- needs_code: çözüm kod yazmayı gerektiriyorsa true.
- unknowns: görevde belirtilmemiş ama çözümü etkileyen noktalar (yoksa boş liste).`;

export const PLAN_PROMPT = (summary: string, requirements: string[]): string => `GÖREV ÖZETİ: ${summary}
GEREKSİNİMLER:
${requirements.map((r, i) => `${i + 1}. ${r}`).join("\n")}

Bu görevi çözmek için 2 ile 3 adımlık bir plan yap. YALNIZCA şu JSON'u döndür:
{"steps": [{"title": "kısa adım başlığı", "deliverable": "bu adımın sonunda elde edilecek somut çıktı"}]}

Son adım, tüm gereksinimleri karşılayan nihai çözümü (gerekiyorsa tam kodu) üretmelidir.`;

export const STEP_PROMPT = (ctx: {
  project: string; title: string; description: string; requirements: string[];
  plan: string[]; previous: Array<{ title: string; output: string }>;
  index: number; stepTitle: string; deliverable: string; isLast: boolean; needsCode: boolean; feedback?: string;
}): string => `PROJE: ${ctx.project}
GÖREV: ${ctx.title}
${ctx.description}

GEREKSİNİMLER:
${ctx.requirements.map((r, i) => `${i + 1}. ${r}`).join("\n")}

PLAN:
${ctx.plan.map((t, i) => `${i + 1}. ${t}`).join("\n")}
${ctx.previous.length ? "\nÖNCEKİ ADIM ÇIKTILARI:\n" + ctx.previous.map(p => `--- ${p.title} ---\n${p.output}`).join("\n") + "\n" : ""}
ŞİMDİ SADECE ${ctx.index + 1}. ADIMI YAP: ${ctx.stepTitle}
Beklenen çıktı: ${ctx.deliverable}
${ctx.isLast ? "Bu SON adım: tüm gereksinimleri karşılayan nihai çözümü yaz." : ""}${ctx.needsCode ? " Kod gerekiyorsa tam kodu ``` ile çevrili blok olarak ver." : ""}
${ctx.feedback ? `\nÖNCEKİ DENEMENDEKİ SORUNLAR (düzelt):\n${ctx.feedback}\n` : ""}
Doğrudan çıktıyı yaz; giriş veya sohbet cümlesi yazma.`;

export const VERIFY_PROMPT = (requirements: string[], answer: string): string => `Aşağıdaki ÇÖZÜM'ün her GEREKSİNİM'i gerçekten karşılayıp karşılamadığını kontrol et. Katı ol: çözümde açıkça yoksa met=false yaz.

GEREKSİNİMLER:
${requirements.map((r, i) => `${i}. ${r}`).join("\n")}

ÇÖZÜM:
"""
${answer}
"""

YALNIZCA şu JSON'u döndür (her gereksinim için bir kayıt):
{"checks": [{"id": 0, "met": true veya false, "evidence": "çözümden KELİMESİ KELİMESİNE alıntı (karşılanmadıysa boş bırak)"}]}`;

export const REVISE_PROMPT = (project: string, title: string, unmet: string[], answer: string): string => `PROJE: ${project}
GÖREV: ${title}

Aşağıdaki mevcut çözümde şu gereksinimler EKSİK veya yetersiz:
${unmet.map((r, i) => `${i + 1}. ${r}`).join("\n")}

MEVCUT ÇÖZÜM:
"""
${answer}
"""

Yalnızca eksik gereksinimleri karşılayan EK/DÜZELTİLMİŞ bölümü yaz (kod varsa tam kodu \`\`\` bloğunda ver). Giriş cümlesi yazma.`;
