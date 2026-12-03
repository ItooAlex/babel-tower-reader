import type { BookFormat, BookMeta, ChapterBundle } from '@/core/types';
import { parseEpub, hueFromTitle } from './epub';
import { bookStats, decodeText, parseFb2, parseHtmlDoc, parseMarkdown, parseTxt } from './textfmt';
import { sha1 } from '@/core/util';
import { saveBook, getBook } from '@/core/storage';
import { countWords } from '@/core/text/segment';

/** 仅当前可导入格式；PDF 已移除，不能加回这里。 */
export const SUPPORTED_EXT = ['epub', 'txt', 'md', 'markdown', 'html', 'htm', 'xhtml', 'fb2'] as const;

function hasPdfMagic(bytes: Uint8Array): boolean {
  // 允许 BOM / 前导空白；只看文件头，避免把普通正文里的 %PDF 字样误判。
  const head = new TextDecoder().decode(bytes.slice(0, 1024)).replace(/^\uFEFF/, '').trimStart();
  return head.startsWith('%PDF');
}

/** PDF 已从支持格式中移除；扩展名和魔数都要拦，避免被当成 TXT 导入。 */
export function isPdfFile(name: string, bytes: Uint8Array): boolean {
  return extOf(name) === 'pdf' || hasPdfMagic(bytes);
}

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function detectFormat(name: string, bytes: Uint8Array): BookFormat | null {
  if (isPdfFile(name, bytes)) return null;
  const ext = extOf(name);
  if (ext === 'epub') return 'epub';
  if (ext === 'fb2') return 'fb2';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return 'html';
  if (ext === 'txt') return 'txt';
  // 魔数嗅探
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'epub';
  const head = new TextDecoder().decode(bytes.slice(0, 400)).trim();
  if (head.startsWith('<?xml') && head.includes('FictionBook')) return 'fb2';
  if (head.startsWith('<')) return 'html';
  return 'txt';
}

export interface ImportResult {
  book: BookMeta;
  bundle: ChapterBundle | null;
  existed: boolean;
}

export async function importFile(file: File, onProgress?: (msg: string) => void): Promise<ImportResult> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (isPdfFile(file.name, bytes)) {
    throw new Error('PDF 格式已不再支持；请先转换为 EPUB、TXT 或 Markdown 后再导入。');
  }
  const format = detectFormat(file.name, bytes);
  if (!format) throw new Error(`不支持的文件格式：${file.name}`);

  const id = (await sha1(buffer)).slice(0, 20);
  const existing = await getBook(id);
  if (existing) return { book: existing, bundle: null, existed: true };

  const baseName = file.name.replace(/\.[^.]+$/, '');
  let title = baseName;
  let author = '';
  let language = 'en';
  let publisher = '';
  let description = '';
  let cover: Blob | null = null;
  let bundle: ChapterBundle;

  onProgress?.('正在解析…');

  if (format === 'epub') {
    const parsed = await parseEpub(buffer, id);
    bundle = parsed.bundle;
    title = parsed.meta.title || baseName;
    author = parsed.meta.author;
    language = parsed.meta.language;
    publisher = parsed.meta.publisher;
    description = parsed.meta.description;
    cover = parsed.meta.cover;
  } else if (format === 'md') {
    const text = decodeText(buffer);
    bundle = parseMarkdown(text, id);
    title = text.match(/^#\s+(.+)$/m)?.[1]?.trim() || baseName;
  } else if (format === 'html') {
    const text = decodeText(buffer);
    bundle = parseHtmlDoc(text, id);
    const m = text.match(/<title[^>]*>([^<]+)<\/title>/i);
    title = m?.[1]?.trim() || baseName;
  } else if (format === 'fb2') {
    const text = decodeText(buffer);
    bundle = parseFb2(text, id);
    const fb2Doc = new DOMParser().parseFromString(text, 'application/xml');
    title = fb2Doc.querySelector('book-title')?.textContent?.trim() || baseName;
    const a = text.match(/<author>[\s\S]*?<last-name>([\s\S]*?)<\/last-name>[\s\S]*?<first-name>([\s\S]*?)<\/first-name>/i);
    if (a) author = `${a[2].trim()} ${a[1].trim()}`;
    const cov = text.match(/<coverpage>[\s\S]*?l:href="#([^"]+)"/i);
    if (cov) {
      const bin = new RegExp(`<binary id="${cov[1]}"[^>]*>([\\s\\S]*?)</binary>`).exec(text);
      if (bin) {
        try {
          const raw = atob(bin[1].replace(/\s/g, ''));
          const arr = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
          cover = new Blob([arr], { type: 'image/jpeg' });
        } catch {
          /* ignore */
        }
      }
    }
  } else {
    const text = decodeText(buffer);
    bundle = parseTxt(text, id);
    const firstLine = text.split('\n').find((l) => l.trim());
    if (firstLine && firstLine.trim().length < 80) title = firstLine.trim();
  }

  const stats = bundle.chapters.length ? bookStats(bundle.chapters) : { wordCount: 0, difficulty: 0 };
  const book: BookMeta = {
    id,
    title: title.slice(0, 200),
    author,
    format,
    size: file.size,
    addedAt: Date.now(),
    language,
    publisher,
    description,
    cover,
    chapterCount: bundle.chapters.length,
    wordCount: stats.wordCount || countWords(baseName),
    hue: hueFromTitle(title),
  };

  await saveBook(book, bundle, buffer, extOf(file.name));
  return { book, bundle, existed: false };
}
