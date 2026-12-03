import JSZip from 'jszip';
import type { Block, Chapter, ChapterBundle, TocItem } from '@/core/types';
import { extractBlocks, stripLeadingTitle } from '@/core/text/html';
import { countWords } from '@/core/text/segment';
import { putAsset } from '@/core/assets';
import { hashString } from '@/core/util';

const XHTML_TYPES = /xhtml|html|xml/;

function joinPath(baseDir: string, href: string): string {
  const clean = decodeURIComponent(href.split('#')[0]);
  if (/^[a-z]+:/i.test(clean)) return clean;
  const parts = (baseDir ? baseDir.split('/') : []).concat(clean.split('/'));
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}

function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(0, i) : '';
}

function findEntry(zip: JSZip, path: string): JSZip.JSZipObject | null {
  return zip.file(path) ?? zip.file(decodeURIComponent(path)) ?? null;
}

function textOf(el: Element | null | undefined, tag: string): string {
  if (!el) return '';
  const nodes = el.getElementsByTagName(tag);
  if (nodes.length) return (nodes[0].textContent ?? '').trim();
  return '';
}

export interface EpubParseResult {
  bundle: ChapterBundle;
  meta: {
    title: string;
    author: string;
    language: string;
    publisher: string;
    description: string;
    cover: Blob | null;
  };
}

export async function parseEpub(buffer: ArrayBuffer, bookId: string): Promise<EpubParseResult> {
  const zip = await JSZip.loadAsync(buffer);

  const containerFile = findEntry(zip, 'META-INF/container.xml');
  if (!containerFile) throw new Error('不是有效的 EPUB：缺少 META-INF/container.xml');
  const containerDoc = new DOMParser().parseFromString(await containerFile.async('text'), 'application/xml');
  const rootfile = containerDoc.querySelector('rootfile');
  const opfPath = rootfile?.getAttribute('full-path');
  if (!opfPath) throw new Error('不是有效的 EPUB：找不到 OPF 文件');

  const opfFile = findEntry(zip, opfPath);
  if (!opfFile) throw new Error('EPUB 内部结构损坏：找不到 ' + opfPath);
  const opf = new DOMParser().parseFromString(await opfFile.async('text'), 'application/xml');
  const opfDir = dirname(opfPath);
  const pkg = opf.querySelector('package') ?? opf.documentElement;

  const metadata = pkg.querySelector('metadata');
  const title =
    textOf(metadata, 'dc:title') || textOf(metadata, 'title') || opfPath.replace(/^.*\//, '').replace(/\.opf$/i, '') || '未命名';
  const author =
    textOf(metadata, 'dc:creator') ||
    textOf(metadata, 'creator') ||
    Array.from(metadata?.getElementsByTagName('meta') ?? [])
      .filter((m) => m.getAttribute('property') === 'dcterms:creator')
      .map((m) => m.textContent?.trim() ?? '')
      .join(', ') ||
    '';
  const language = textOf(metadata, 'dc:language') || textOf(metadata, 'language') || 'en';
  const publisher = textOf(metadata, 'dc:publisher') || textOf(metadata, 'publisher');
  const description = (textOf(metadata, 'dc:description') || textOf(metadata, 'description') || '').replace(/<[^>]+>/g, '').slice(0, 600);

  // ---- manifest ----
  interface Item {
    id: string;
    href: string;
    path: string;
    type: string;
    properties: string;
  }
  const items = new Map<string, Item>();
  for (const el of Array.from(pkg.querySelectorAll('manifest > item'))) {
    const id = el.getAttribute('id') ?? '';
    const href = el.getAttribute('href') ?? '';
    if (!id || !href) continue;
    items.set(id, {
      id,
      href,
      path: joinPath(opfDir, href),
      type: el.getAttribute('media-type') ?? '',
      properties: el.getAttribute('properties') ?? '',
    });
  }

  // ---- cover ----
  let coverBlob: Blob | null = null;
  const coverId =
    Array.from(metadata?.getElementsByTagName('meta') ?? []).find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content') ?? '';
  const coverItem =
    (coverId && items.get(coverId)) || Array.from(items.values()).find((i) => i.properties.includes('cover-image')) || null;
  if (coverItem) {
    const f = findEntry(zip, coverItem.path);
    if (f) {
      const blob = await f.async('blob');
      coverBlob = new Blob([blob], { type: coverItem.type || 'image/jpeg' });
    }
  }

  // ---- spine ----
  const spineEl = pkg.querySelector('spine');
  const spineItems: Item[] = [];
  for (const ref of Array.from(spineEl?.querySelectorAll('itemref') ?? [])) {
    if (ref.getAttribute('linear') === 'no') continue;
    const item = items.get(ref.getAttribute('idref') ?? '');
    if (item && XHTML_TYPES.test(item.type)) spineItems.push(item);
  }

  // ---- toc ----
  const tocMap = new Map<string, { label: string; level: number }>();
  const navItem = Array.from(items.values()).find((i) => i.properties.split(/\s+/).includes('nav'));
  const ncxId = spineEl?.getAttribute('toc');
  const ncxItem = (ncxId && items.get(ncxId)) || Array.from(items.values()).find((i) => i.type === 'application/x-dtbncx+xml');

  if (navItem) {
    const f = findEntry(zip, navItem.path);
    if (f) {
      const doc = new DOMParser().parseFromString(await f.async('text'), 'text/html');
      const navs = Array.from(doc.querySelectorAll('nav'));
      const tocNav =
        navs.find((n) => {
          const t = n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '';
          return t.split(/\s+/).includes('toc');
        }) || navs[0];
      if (tocNav) {
        const walkList = (ol: Element, level: number) => {
          for (const li of Array.from(ol.children)) {
            if (li.tagName !== 'LI') continue;
            const a = li.querySelector(':scope > a');
            const label = (a?.textContent ?? '').replace(/\s+/g, ' ').trim();
            const href = a?.getAttribute('href') ?? '';
            if (href) {
              const p = joinPath(dirname(navItem.path), href);
              if (!tocMap.has(p)) tocMap.set(p, { label: label || '未命名章节', level });
            }
            const sub = li.querySelector(':scope > ol');
            if (sub) walkList(sub, level + 1);
          }
        };
        const rootOl = tocNav.querySelector('ol');
        if (rootOl) walkList(rootOl, 0);
      }
    }
  } else if (ncxItem) {
    const f = findEntry(zip, ncxItem.path);
    if (f) {
      const doc = new DOMParser().parseFromString(await f.async('text'), 'application/xml');
      const walkPoint = (np: Element, level: number) => {
        const label = np.querySelector('navLabel > text')?.textContent?.trim() ?? '';
        const src = np.querySelector(':scope > content')?.getAttribute('src') ?? '';
        if (src) {
          const p = joinPath(dirname(ncxItem.path), src);
          if (!tocMap.has(p)) tocMap.set(p, { label: label || '未命名章节', level });
        }
        for (const child of Array.from(np.children)) {
          if (child.tagName === 'navPoint') walkPoint(child, level + 1);
        }
      };
      for (const np of Array.from(doc.querySelectorAll('navMap > navPoint'))) walkPoint(np, 0);
    }
  }

  // ---- chapters ----
  const chapters: Chapter[] = [];
  const toc: TocItem[] = [];
  let wordCount = 0;
  let imageBytes = 0;

  for (let i = 0; i < spineItems.length; i++) {
    const item = spineItems[i];
    const f = findEntry(zip, item.path);
    if (!f) continue;
    let raw: string;
    try {
      raw = await f.async('text');
    } catch {
      continue;
    }
    if (!raw.trim()) continue;
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    doc.querySelectorAll('nav, script, style').forEach((n) => n.remove());
    const body = doc.body;
    if (!body) continue;

    const blocks: Block[] = extractBlocks(body, {
      resolveImage: (src) => {
        if (!src || src.startsWith('data:')) return src || null;
        try {
          const p = joinPath(dirname(item.path), src);
          if (findEntry(zip, p)) return `asset:${p}`;
        } catch {
          /* ignore */
        }
        return null;
      },
    });

    const textLen = blocks.reduce((n, b) => n + ('text' in b ? b.text.length : 0), 0);
    if (textLen < 2 && !blocks.some((b) => b.t === 'img')) continue;

    // 提取本章图片资源
    for (const b of blocks) {
      if (b.t === 'img' && b.src.startsWith('asset:') && imageBytes < 60 * 1024 * 1024) {
        const p = b.src.slice(6);
        const imgFile = findEntry(zip, p);
        if (imgFile) {
          const blob = await imgFile.async('blob');
          imageBytes += blob.size;
          const ext = p.split('.').pop()?.toLowerCase() ?? '';
          const mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'svg' ? 'image/svg+xml' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
          await putAsset(bookId, p, new Blob([blob], { type: mime }));
        }
      }
    }

    const heading = blocks.find((b) => b.t === 'h') as Extract<Block, { t: 'h' }> | undefined;
    const mapped = tocMap.get(item.path);
    const label = mapped?.label || heading?.text || `第 ${chapters.length + 1} 章`;

    const chapter: Chapter = {
      id: `${bookId}-c${chapters.length}`,
      title: label.slice(0, 120),
      blocks: stripLeadingTitle(blocks, label),
    };
    chapters.push(chapter);
    wordCount += countWords(blocks.map((b) => ('text' in b ? b.text : '')).join(' '));
    toc.push({ label: chapter.title, chapterIndex: chapters.length - 1, level: mapped?.level ?? 0 });
  }

  if (!chapters.length) throw new Error('EPUB 中没有可阅读的正文');

  const bundle: ChapterBundle = { bookId, chapters, toc };
  return {
    bundle,
    meta: {
      title: title.trim() || '未命名',
      author: author.trim(),
      language,
      publisher,
      description,
      cover: coverBlob,
    },
  };
}

export function hueFromTitle(title: string): number {
  return hashString(title) % 360;
}
