/**
 * 断句与分词：优先使用浏览器内置 Intl.Segmenter（ICU 规则，质量等同于系统级实现），
 * 仅在不支持时退回到正则。
 */

const sentenceCache = new Map<string, string[]>();

let segEn: any = null;
let segZh: any = null;
try {
  segEn = new Intl.Segmenter('en', { granularity: 'sentence' });
  segZh = new Intl.Segmenter('zh', { granularity: 'sentence' });
} catch {
  /* ignore */
}

export function splitSentences(text: string, lang = 'en'): string[] {
  const key = `${lang}:${text}`;
  const hit = sentenceCache.get(key);
  if (hit) return hit;
  let out: string[] = [];
  try {
    const seg = lang.startsWith('zh') ? segZh : segEn;
    if (seg) {
      for (const s of seg.segment(text)) out.push(s.segment);
    }
  } catch {
    /* ignore */
  }
  if (!out.length) out = fallbackSentences(text);
  // 合并被误切的过短片段（如 "Mr." 之后的句号）
  out = mergeShortFragments(out);
  if (sentenceCache.size > 2000) sentenceCache.clear();
  sentenceCache.set(key, out);
  return out;
}

function fallbackSentences(text: string): string[] {
  const parts = text.match(/[^.!?…]+[.!?…]+["'”’)\]]*\s*|[^.!?…]+$/g);
  return parts ?? [text];
}

function mergeShortFragments(parts: string[]): string[] {
  const out: string[] = [];
  for (const p of parts) {
    if (!p.trim()) continue;
    const prev = out[out.length - 1];
    const stripped = p.trim();
    // 长度过短且不像完整句（如 "Mr." "Dr." "J."），并入下一句
    if (prev !== undefined && stripped.length <= 3 && !/[.!?…]/.test(stripped)) {
      out[out.length - 1] = prev + p;
      continue;
    }
    if (prev !== undefined && prev.trim().length <= 3 && /^[A-Z]/.test(stripped)) {
      out[out.length - 1] = prev + p;
      continue;
    }
    out.push(p);
  }
  return out.length ? out : parts.filter((p) => p.trim());
}

export interface SentenceSpan {
  text: string;
  start: number;
  end: number;
}

/** 返回带字符偏移的句子（用于在段落中包裹可点击 span） */
export function sentenceSpans(text: string, lang = 'en'): SentenceSpan[] {
  const out: SentenceSpan[] = [];
  try {
    const seg = lang.startsWith('zh') ? segZh : segEn;
    if (seg) {
      for (const s of seg.segment(text)) out.push({ text: s.segment, start: s.index, end: s.index + s.segment.length });
    }
  } catch {
    /* ignore */
  }
  if (!out.length) {
    let pos = 0;
    for (const s of splitSentences(text, lang)) {
      const idx = text.indexOf(s, pos);
      const start = idx >= 0 ? idx : pos;
      out.push({ text: s, start, end: start + s.length });
      pos = start + s.length;
    }
  }
  // 过滤纯空白片段
  return out.filter((s) => s.text.trim().length > 0);
}

export function countWords(text: string): number {
  const m = text.match(/[A-Za-z][A-Za-z'’-]*/g);
  return m ? m.length : 0;
}

/** 估算英文难度：返回 0-100 的显示用刻度（基于平均词长与长词比例） */
export function roughDifficulty(text: string): number {
  const words = text.match(/[A-Za-z][A-Za-z'’-]*/g) ?? [];
  if (!words.length) return 0;
  let long = 0;
  let total = 0;
  for (const w of words) {
    total += w.length;
    if (w.length >= 8) long++;
  }
  const avg = total / words.length;
  const ratio = long / words.length;
  return Math.round(Math.min(100, Math.max(0, (avg - 4) * 12 + ratio * 90)));
}
