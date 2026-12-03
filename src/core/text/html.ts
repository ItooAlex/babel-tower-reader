import type { Block, Run } from '@/core/types';

const TEXT_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'LI', 'PRE', 'FIGCAPTION', 'DD', 'DT', 'TD', 'TH', 'CITE']);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'SVG', 'NOSCRIPT', 'RT', 'RP', 'HEAD', 'TITLE', 'META', 'LINK']);
const BLOCK_TAGS = new Set([
  'P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'BLOCKQUOTE', 'UL', 'OL', 'LI', 'PRE', 'FIGURE', 'FIGCAPTION', 'TABLE', 'TR', 'TD', 'TH', 'HR', 'DL', 'DD', 'DT', 'BODY',
]);

interface Frag {
  text: string;
  runs: Run[];
}

function pushRun(frag: Frag, start: number, end: number, style: { b?: 1; i?: 1 }) {
  if (end <= start) return;
  const last = frag.runs[frag.runs.length - 1];
  if (last && last.end === start && last.b === style.b && last.i === style.i) {
    last.end = end;
    return;
  }
  frag.runs.push({ start, end, ...(style.b ? { b: 1 } : {}), ...(style.i ? { i: 1 } : {}) } as Run);
}

function extractInline(node: Node, frag: Frag, style: { b?: 1; i?: 1 } = {}): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.nodeValue ?? '').replace(/\s+/g, ' ');
    if (!text) return;
    const start = frag.text.length;
    frag.text += text;
    pushRun(frag, start, frag.text.length, style);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  if (SKIP_TAGS.has(el.tagName)) return;
  if (el.tagName === 'BR') {
    frag.text += '\n';
    return;
  }
  if (el.tagName === 'IMG') {
    const alt = el.getAttribute('alt');
    if (alt) frag.text += ` [${alt}] `;
    return;
  }
  const next = { ...style };
  if (el.tagName === 'B' || el.tagName === 'STRONG') next.b = 1;
  if (el.tagName === 'I' || el.tagName === 'EM') next.i = 1;
  for (const child of Array.from(el.childNodes)) extractInline(child, frag, next);
}

function hasBlockChild(el: Element): boolean {
  for (const child of Array.from(el.children)) {
    if (BLOCK_TAGS.has(child.tagName)) return true;
  }
  return false;
}

function clean(text: string): string {
  return text
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

function trimRuns(frag: Frag, text: string): Run[] {
  const lead = frag.text.length - frag.text.trimStart().length;
  const tail = frag.text.trimEnd().length;
  const runs: Run[] = [];
  for (const r of frag.runs) {
    const s = Math.max(r.start, lead) - lead;
    const e = Math.min(r.end, tail) - lead;
    if (e > s) runs.push({ ...r, start: s, end: e });
  }
  void text;
  return runs;
}

export interface ExtractOptions {
  resolveImage?: (src: string) => string | null;
  chapterFallbackTitle?: string;
}

/** 将 XHTML / HTML 元素转换为统一的 Block 序列 */
export function extractBlocks(root: Element, opts: ExtractOptions = {}): Block[] {
  const out: Block[] = [];
  walk(root, out, opts, 0);
  return out;
}

function walk(el: Element, out: Block[], opts: ExtractOptions, depth: number): void {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = clean(node.nodeValue ?? '');
      if (text) out.push({ t: 'p', text });
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const child = node as Element;
    const tag = child.tagName;
    if (SKIP_TAGS.has(tag)) continue;

    if (tag === 'HR') {
      out.push({ t: 'hr' });
      continue;
    }
    if (tag === 'IMG') {
      const src = child.getAttribute('src') || '';
      const resolved = opts.resolveImage?.(src) ?? src;
      if (resolved) out.push({ t: 'img', src: resolved, alt: child.getAttribute('alt') ?? '' });
      continue;
    }
    if (tag === 'FIGURE') {
      walk(child, out, opts, depth);
      continue;
    }

    const isListItem = tag === 'LI';
    const treatAsText = TEXT_TAGS.has(tag) || (tag === 'DIV' && !hasBlockChild(child));

    if (treatAsText) {
      // 仅含图片的块
      const imgs = Array.from(child.querySelectorAll('img'));
      const frag: Frag = { text: '', runs: [] };
      extractInline(child, frag);
      const text = clean(frag.text);
      if (!text && imgs.length) {
        for (const img of imgs) {
          const src = img.getAttribute('src') || '';
          const resolved = opts.resolveImage?.(src) ?? src;
          if (resolved) out.push({ t: 'img', src: resolved, alt: img.getAttribute('alt') ?? '' });
        }
        continue;
      }
      if (!text) continue;

      if (/^H[1-6]$/.test(tag)) {
        out.push({ t: 'h', level: Number(tag[1]), text, runs: trimRuns(frag, text) });
      } else if (tag === 'PRE') {
        out.push({ t: 'pre', text });
      } else if (tag === 'BLOCKQUOTE') {
        out.push({ t: 'q', text, runs: trimRuns(frag, text) });
      } else if (isListItem) {
        const ordered = child.parentElement?.tagName === 'OL';
        out.push({ t: 'li', text, runs: trimRuns(frag, text), ordered, depth });
      } else {
        out.push({ t: 'p', text, runs: trimRuns(frag, text) });
      }
      // 段落内嵌图（有文字又有图）
      if (imgs.length && text) {
        for (const img of imgs) {
          const src = img.getAttribute('src') || '';
          const resolved = opts.resolveImage?.(src) ?? src;
          if (resolved) out.push({ t: 'img', src: resolved, alt: img.getAttribute('alt') ?? '' });
        }
      }
      continue;
    }

    // 容器
    const nextDepth = tag === 'UL' || tag === 'OL' ? depth + 1 : depth;
    walk(child, out, opts, nextDepth);
  }
}

/** 去掉正文开头与章节标题重复的标题块（很多 EPUB 正文里又写了一遍章名） */
export function stripLeadingTitle(blocks: Block[], title: string): Block[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
  const t = norm(title);
  if (!t) return blocks;
  let i = 0;
  while (i < blocks.length && blocks[i].t === 'h') {
    const h = norm((blocks[i] as Extract<Block, { t: 'h' }>).text);
    if (h && (h === t || t.startsWith(h) || h.startsWith(t))) {
      i++;
      continue;
    }
    break;
  }
  const rest = blocks.slice(i);
  return rest.length ? rest : blocks;
}
