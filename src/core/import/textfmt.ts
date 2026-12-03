import type { Block, Chapter, ChapterBundle } from '@/core/types';
import { extractBlocks } from '@/core/text/html';
import { countWords, roughDifficulty } from '@/core/text/segment';

const utf8 = new TextDecoder('utf-8', { fatal: false });

export function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return utf8.decode(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const asUtf8 = utf8.decode(bytes);
  const bad = (asUtf8.match(/\ufffd/g) ?? []).length;
  if (bad > asUtf8.length / 800) {
    for (const enc of ['gbk', 'big5', 'shift_jis', 'windows-1252']) {
      try {
        const decoded = new TextDecoder(enc).decode(bytes);
        if ((decoded.match(/\ufffd/g) ?? []).length < bad / 3) return decoded;
      } catch {
        /* unsupported */
      }
    }
  }
  return asUtf8;
}

const CHAPTER_RE = /^\s*(chapter|part|book|section|volume)\s+([0-9]{1,3}|[ivxlcdm]{1,8})\b[^\n]{0,80}$/i;
const SPECIAL_RE = /^\s*(prologue|epilogue|introduction|preface|foreword|afterword|appendix)\b[^\n]{0,60}$/i;

export function parseTxt(text: string, bookId: string): ChapterBundle {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const lines = normalized.split('\n');
  const marks: { line: number; title: string }[] = [];

  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t || t.length > 90) return;
    if (CHAPTER_RE.test(t) || SPECIAL_RE.test(t)) marks.push({ line: i, title: t });
    else if (t.length <= 48 && /^[A-Z0-9 ,.'’\-—:&]+$/.test(t) && /[A-Z]{3}/.test(t)) marks.push({ line: i, title: t });
  });

  const chapters: Chapter[] = [];
  const pushChapter = (title: string, chunk: string[]) => {
    const blocks: Block[] = [];
    let buf: string[] = [];
    const flush = () => {
      const p = buf.join(' ').trim();
      if (p) blocks.push({ t: 'p', text: p });
      buf = [];
    };
    for (const line of chunk) {
      if (!line.trim()) flush();
      else buf.push(line.trim());
    }
    flush();
    if (!blocks.length) return;
    chapters.push({ id: `${bookId}-c${chapters.length}`, title: title || `第 ${chapters.length + 1} 节`, blocks });
  };

  if (marks.length >= 3) {
    if (marks[0].line > 0) {
      const preface = lines.slice(0, marks[0].line);
      if (preface.join('').trim().length > 200) pushChapter('前言', preface);
    }
    marks.forEach((m, idx) => {
      const end = idx + 1 < marks.length ? marks[idx + 1].line : lines.length;
      pushChapter(m.title, lines.slice(m.line + 1, end));
    });
  } else {
    // 无章节标记：按约 7000 词切块
    const paragraphs = normalized.split(/\n\s*\n/);
    let bucket: string[] = [];
    let words = 0;
    let n = 1;
    for (const p of paragraphs) {
      bucket.push(p);
      words += countWords(p);
      if (words > 7000) {
        pushChapter(`第 ${n} 节`, bucket.join('\n').split('\n'));
        n++;
        bucket = [];
        words = 0;
      }
    }
    if (bucket.join('').trim()) pushChapter(`第 ${n} 节`, bucket.join('\n').split('\n'));
  }

  if (!chapters.length) throw new Error('文本内容为空');
  return { bookId, chapters, toc: chapters.map((c, i) => ({ label: c.title, chapterIndex: i, level: 0 })) };
}

export function parseMarkdown(md: string, bookId: string): ChapterBundle {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const chapters: Chapter[] = [];
  let blocks: Block[] = [];
  let currentTitle = '正文';
  let inCode = false;
  let codeBuf: string[] = [];
  let para: string[] = [];

  const flushPara = () => {
    const text = para.join(' ').trim();
    para = [];
    if (!text) return;
    const runs = parseInlineMarks(text, blocks);
    if (runs) blocks.push({ t: 'p', text: runs.text, runs: runs.runs });
    else blocks.push({ t: 'p', text });
  };
  const flushChapter = () => {
    flushPara();
    if (blocks.length) {
      chapters.push({ id: `${bookId}-c${chapters.length}`, title: currentTitle, blocks });
      blocks = [];
    }
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      if (inCode) {
        blocks.push({ t: 'pre', text: codeBuf.join('\n') });
        codeBuf = [];
        inCode = false;
      } else {
        flushPara();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushPara();
      const level = h[1].length;
      if (level <= 2 && blocks.length > 0) {
        flushChapter();
        currentTitle = h[2].trim();
      }
      blocks.push({ t: 'h', level, text: h[2].trim() });
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flushPara();
      blocks.push({ t: 'hr' });
      continue;
    }
    const li = line.match(/^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/);
    if (li) {
      flushPara();
      blocks.push({ t: 'li', text: li[3].trim(), ordered: !!li[2] });
      continue;
    }
    const q = line.match(/^\s*>\s?(.*)$/);
    if (q) {
      flushPara();
      blocks.push({ t: 'q', text: q[1].trim() });
      continue;
    }
    const img = line.match(/^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if (img) {
      flushPara();
      blocks.push({ t: 'img', src: img[2], alt: img[1] });
      continue;
    }
    if (!line.trim()) flushPara();
    else para.push(line.trim());
  }
  flushChapter();
  if (!chapters.length) throw new Error('Markdown 内容为空');
  return { bookId, chapters, toc: chapters.map((c, i) => ({ label: c.title, chapterIndex: i, level: 0 })) };
}

/** 解析 **bold** 与 *italic*，返回纯文本 + runs（位置基于纯文本） */
export function parseInlineMarks(raw: string, _ctx?: unknown): { text: string; runs: any[] } | null {
  if (!/\*\*|\*|__|_/.test(raw)) return null;
  let text = '';
  const runs: any[] = [];
  let i = 0;
  const stack: { b?: 1; i?: 1 } = {};
  while (i < raw.length) {
    if (raw.startsWith('**', i) || raw.startsWith('__', i)) {
      const marker = raw.slice(i, i + 2);
      const end = raw.indexOf(marker, i + 2);
      if (end > i) {
        const inner = raw.slice(i + 2, end);
        const s = text.length;
        text += inner;
        runs.push({ start: s, end: text.length, b: 1, ...(stack.i ? { i: 1 } : {}) });
        i = end + 2;
        continue;
      }
    }
    if (raw[i] === '*' || raw[i] === '_') {
      const marker = raw[i];
      const end = raw.indexOf(marker, i + 1);
      if (end > i + 1 && !raw.slice(i + 1, end).includes('\n')) {
        const inner = raw.slice(i + 1, end);
        const s = text.length;
        text += inner;
        runs.push({ start: s, end: text.length, i: 1 });
        i = end + 1;
        continue;
      }
    }
    text += raw[i];
    i++;
  }
  if (!runs.length) return null;
  return { text: text.trim(), runs };
}

export function parseHtmlDoc(html: string, bookId: string): ChapterBundle {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, nav').forEach((n) => n.remove());
  const body = doc.body;
  if (!body) throw new Error('HTML 内容为空');
  const all = extractBlocks(body);
  if (!all.length) throw new Error('HTML 中没有可阅读的正文');

  // 单章内容过长时按标题切分
  const headingIdx = all.map((b, i) => (b.t === 'h' && (b.level === 1 || b.level === 2) ? i : -1)).filter((i) => i > 0);
  const chapters: Chapter[] = [];
  if (headingIdx.length >= 2 && all.length > 60) {
    let start = 0;
    for (const idx of headingIdx) {
      const seg = all.slice(start, idx);
      if (seg.length) {
        const h = seg.find((b) => b.t === 'h') as any;
        chapters.push({ id: `${bookId}-c${chapters.length}`, title: h?.text ?? `第 ${chapters.length + 1} 节`, blocks: seg });
      }
      start = idx;
    }
    if (start < all.length) {
      const seg = all.slice(start);
      const h = seg.find((b) => b.t === 'h') as any;
      chapters.push({ id: `${bookId}-c${chapters.length}`, title: h?.text ?? `第 ${chapters.length + 1} 节`, blocks: seg });
    }
  } else {
    const t = doc.title?.trim();
    chapters.push({ id: `${bookId}-c0`, title: t || '正文', blocks: all });
  }
  return { bookId, chapters, toc: chapters.map((c, i) => ({ label: c.title, chapterIndex: i, level: 0 })) };
}

export function parseFb2(xml: string, bookId: string): ChapterBundle {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) throw new Error('FB2 文件解析失败');
  const bodies = Array.from(doc.getElementsByTagName('body'));
  const chapters: Chapter[] = [];

  const walkSection = (section: Element, depth: number) => {
    const blocks: Block[] = [];
    const titleEl = Array.from(section.children).find((c) => c.tagName === 'title');
    let title = '';
    if (titleEl) {
      title = Array.from(titleEl.getElementsByTagName('p')).map((p) => p.textContent?.trim() ?? '').join(' ').trim();
      if (!title) title = titleEl.textContent?.trim() ?? '';
    }
    for (const child of Array.from(section.children)) {
      if (child.tagName === 'title') continue;
      if (child.tagName === 'section') {
        // 子节优先独立成章
        continue;
      }
      if (child.tagName === 'p') {
        const text = (child.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text) blocks.push({ t: 'p', text });
      } else if (child.tagName === 'subtitle') {
        const text = (child.textContent ?? '').trim();
        if (text) blocks.push({ t: 'h', level: 3, text });
      } else if (child.tagName === 'empty-line') {
        blocks.push({ t: 'hr' });
      } else if (child.tagName === 'epigraph' || child.tagName === 'cite') {
        const text = (child.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text) blocks.push({ t: 'q', text });
      } else if (child.tagName === 'image') {
        const href = child.getAttribute('l:href') || child.getAttribute('href');
        if (href) blocks.push({ t: 'img', src: `fb2:${href.replace(/^#/, '')}` });
      } else if (child.tagName === 'poem' || child.tagName === 'stanza') {
        const text = (child.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text) blocks.push({ t: 'q', text });
      }
    }
    if (blocks.length) {
      chapters.push({ id: `${bookId}-c${chapters.length}`, title: title || `第 ${chapters.length + 1} 章`, blocks });
    }
    for (const sub of Array.from(section.children)) {
      if (sub.tagName === 'section') walkSection(sub, depth + 1);
    }
  };

  for (const body of bodies) {
    for (const child of Array.from(body.children)) {
      if (child.tagName === 'section') walkSection(child, 0);
      else if (child.tagName === 'title') {
        const text = Array.from(child.getElementsByTagName('p')).map((p) => p.textContent ?? '').join(' ').trim();
        if (text && !chapters.length) {
          chapters.push({ id: `${bookId}-c0`, title: text, blocks: [{ t: 'h', level: 1, text }] });
        }
      }
    }
  }
  if (!chapters.length) throw new Error('FB2 中没有可阅读的正文');
  return { bookId, chapters, toc: chapters.map((c, i) => ({ label: c.title, chapterIndex: i, level: 0 })) };
}

export function bookStats(chapters: Chapter[]) {
  const text = chapters.map((c) => c.blocks.map((b) => ('text' in b ? b.text : '')).join(' ')).join('\n');
  return { wordCount: countWords(text), difficulty: roughDifficulty(text) };
}
