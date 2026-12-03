import { idb, STORES } from '@/core/idb';
import { sha1 } from '@/core/util';

/** 句子/段落译文长期缓存：与 AI 供应商无关，换模型也不会重复计费 */
async function keyOf(text: string, lang: string): Promise<string> {
  return `zh:${lang}:${await sha1(text)}`;
}

export async function getTranslations(texts: string[], lang: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(
    texts.map(async (t) => {
      const rec = await idb.get<{ key: string; value: string }>(STORES.aiCache, await keyOf(t, lang));
      if (rec?.value) out.set(t, rec.value);
    }),
  );
  return out;
}

export async function putTranslations(entries: [string, string][], lang: string): Promise<void> {
  await Promise.all(
    entries
      .filter(([, zh]) => zh && zh.trim())
      .map(async ([text, zh]) => {
        const k = await keyOf(text, lang);
        await idb.put(STORES.aiCache, { key: k, value: zh, at: Date.now() });
      }),
  );
}
