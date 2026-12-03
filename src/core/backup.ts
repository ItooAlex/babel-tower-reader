import JSZip from 'jszip';
import { idb, STORES } from '@/core/idb';
import type { AppSettings, BookMeta, Highlight, ReadingProgress, ReviewLog, VocabEntry } from '@/core/types';
import { isLegacyPdfBook } from '@/core/types';
import {
  DEFAULT_ANKI,
  DEFAULT_READER,
  DEFAULT_SETTINGS,
  deviceId,
  getBookExt,
  getRawFile,
  isVocabLike,
  loadSettings,
  normalizeSrsSettings,
  normalizeVocab,
  persistSettings,
} from '@/core/storage';

const FORMAT = 2;

/** 备份只携带“阅读数据 + 展示偏好”，不携带任何凭据或连接端点。 */
type BackupSettings = Pick<AppSettings, 'reader' | 'srs' | 'anki' | 'ui'>;

export interface BackupManifest {
  format: number;
  exportedAt: number;
  deviceId: string;
  includeBooks: boolean;
  secretsExcluded: true;
  counts: { books: number; vocab: number; reviewLogs?: number; highlights: number; progress: number };
}

function pickBackupSettings(s: AppSettings): BackupSettings {
  return { reader: s.reader, srs: s.srs, anki: s.anki, ui: s.ui };
}

function asArray(value: unknown, label: string): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`备份数据损坏：${label} 必须是数组`);
  return value;
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`备份数据损坏：${label} 必须是对象`);
  return value as Record<string, unknown>;
}

/** 只接受白名单字段：老备份里的 ai/sync（可能含 Key、密码、恶意 baseUrl）一律丢弃。 */
function mergeBackupSettings(raw: any, current: AppSettings): AppSettings {
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  return {
    ...current,
    reader: { ...DEFAULT_READER, ...obj(raw?.reader) } as AppSettings['reader'],
    srs: raw?.srs ? normalizeSrsSettings(raw.srs) : current.srs,
    anki: { ...DEFAULT_ANKI, ...obj(raw?.anki) } as AppSettings['anki'],
    ui: { ...DEFAULT_SETTINGS.ui, ...obj(raw?.ui) } as AppSettings['ui'],
  };
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function exportBackup(includeBooks: boolean, onProgress?: (s: string) => void): Promise<Blob> {
  const [books, rawProgress, rawVocab, rawReviewLogs, rawHighlights, settings] = await Promise.all([
    idb.getAll<BookMeta>(STORES.books),
    idb.getAll<ReadingProgress>(STORES.progress),
    idb.getAll<VocabEntry>(STORES.vocab),
    idb.getAll<ReviewLog>(STORES.reviewLogs),
    idb.getAll<Highlight>(STORES.highlights),
    loadSettings(),
  ]);
  // 坏记录不进入备份：备份应只包含本版本能安全恢复的数据。
  const progress = rawProgress.filter((p) => !!p && typeof p.bookId === 'string' && Number.isFinite(p.updatedAt));
  const vocab = rawVocab.filter(isVocabLike).map(normalizeVocab);
  const reviewLogs = rawReviewLogs.filter((log) => !!log && typeof log.id === 'string' && Number.isFinite(log.reviewedAt));
  const highlights = rawHighlights.filter((h) => !!h && typeof h.id === 'string' && typeof h.bookId === 'string');

  const zip = new JSZip();
  const bookEntries: any[] = [];

  // 旧 PDF 的记录和原文件仍保留在备份中，作为用户文件副本；恢复时跳过，不再导入书架。
  for (const b of books) {
    const { cover, ...rest } = b;
    const ext = await getBookExt(b.id);
    bookEntries.push({ ...rest, ext, coverB64: cover ? await blobToBase64(cover) : null });
    if (includeBooks) {
      onProgress?.(`打包《${b.title}》…`);
      const blob = await getRawFile(b.id);
      if (blob) zip.file(`books/${b.id}.${ext}`, await blob.arrayBuffer());
    }
  }

  const payload = {
    settings: pickBackupSettings(settings),
    books: bookEntries,
    progress,
    vocab,
    reviewLogs,
    highlights,
  };
  zip.file('data.json', JSON.stringify(payload));
  zip.file(
    'manifest.json',
    JSON.stringify({
      format: FORMAT,
      exportedAt: Date.now(),
      deviceId: await deviceId(),
      includeBooks,
      secretsExcluded: true,
      counts: { books: books.length, vocab: vocab.length, reviewLogs: reviewLogs.length, highlights: highlights.length, progress: progress.length },
    } satisfies BackupManifest),
  );

  onProgress?.('压缩中…');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
}

export interface RestoreResult {
  books: number;
  vocab: number;
  reviewLogs: number;
  highlights: number;
  progress: number;
  /** 因缺少原文件或已存在而跳过的书。 */
  skipped: number;
  /** 其中因 PDF 已停止支持而跳过的旧书。 */
  unsupported: number;
}

export async function importBackup(file: Blob, onProgress?: (s: string) => void): Promise<RestoreResult> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const manifestFile = zip.file('manifest.json');
  if (manifestFile) {
    try {
      const manifest = JSON.parse(await manifestFile.async('text')) as Partial<BackupManifest>;
      const format = Number(manifest?.format ?? 1);
      if (Number.isFinite(format) && format > FORMAT) {
        throw new Error('备份由更新版本的巴别塔阅读创建，请升级后再恢复');
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('备份由更新版本')) throw e;
      // manifest 损坏时按旧备份尝试，真正的数据校验在 data.json
    }
  }
  const dataFile = zip.file('data.json');
  if (!dataFile) throw new Error('不是有效的巴别塔备份文件');
  const payload = asRecord(JSON.parse(await dataFile.async('text')), 'data.json');

  // 先做完整结构校验，再写任何设置/数据。坏备份不能留下“设置已改、数据只恢复一半”的状态。
  const rawBooks = asArray(payload.books, 'books');
  const rawVocab = asArray(payload.vocab, 'vocab');
  const rawReviewLogs = asArray(payload.reviewLogs, 'reviewLogs');
  const rawHighlights = asArray(payload.highlights, 'highlights');
  const rawProgress = asArray(payload.progress, 'progress');

  const books = rawBooks.map((b, i) => {
    const rec = asRecord(b, `books[${i}]`);
    if (typeof rec.id !== 'string' || !rec.id || typeof rec.title !== 'string') {
      throw new Error(`备份数据损坏：books[${i}] 缺少 id/title`);
    }
    const ext = String(rec.ext ?? 'epub').toLowerCase();
    if (!/^[a-z0-9]+$/.test(ext)) throw new Error(`备份数据损坏：books[${i}] 扩展名非法`);
    return { ...rec, id: rec.id, title: rec.title, ext } as Record<string, unknown> & { id: string; title: string; ext: string };
  });

  const vocab = rawVocab.map((v, i) => {
    if (!isVocabLike(v)) throw new Error(`备份数据损坏：vocab[${i}] 缺少 id/lemma/zh`);
    return normalizeVocab(v);
  });

  const reviewLogs = rawReviewLogs.filter((log): log is ReviewLog => {
    if (!log || typeof log !== 'object') return false;
    const x = log as Partial<ReviewLog>;
    return typeof x.id === 'string' && Number.isFinite(x.reviewedAt);
  });

  const highlights = rawHighlights.map((h, i) => {
    const rec = asRecord(h, `highlights[${i}]`);
    if (typeof rec.id !== 'string' || !rec.id || typeof rec.bookId !== 'string' || !rec.bookId) {
      throw new Error(`备份数据损坏：highlights[${i}] 缺少 id/bookId`);
    }
    return rec as unknown as Highlight;
  });

  const progress = rawProgress.map((p, i) => {
    const rec = asRecord(p, `progress[${i}]`);
    if (typeof rec.bookId !== 'string' || !rec.bookId || !Number.isFinite(rec.updatedAt)) {
      throw new Error(`备份数据损坏：progress[${i}] 缺少 bookId/updatedAt`);
    }
    return rec as unknown as ReadingProgress;
  });

  if (payload.settings !== undefined) asRecord(payload.settings, 'settings');

  const result: RestoreResult = { books: 0, vocab: 0, reviewLogs: 0, highlights: 0, progress: 0, skipped: 0, unsupported: 0 };

  if (payload.settings) {
    const current = await loadSettings();
    await persistSettings(mergeBackupSettings(payload.settings, current));
  }

  // 书籍：有文件才恢复
  for (const b of books) {
    const ext = b.ext;
    // 旧备份可能仍带 PDF；不要在恢复阶段重新把它导入成书籍。
    if (isLegacyPdfBook(b as unknown as BookMeta) || ext === 'pdf') {
      result.unsupported++;
      result.skipped++;
      continue;
    }
    const entry = zip.file(`books/${b.id}.${ext}`);
    if (!entry) {
      result.skipped++;
      continue;
    }
    const existing = await idb.get<BookMeta>(STORES.books, b.id);
    if (existing) {
      result.skipped++;
      continue;
    }
    onProgress?.(`恢复《${b.title}》…`);
    const buf = await entry.async('arraybuffer');
    const { importFile } = await import('@/core/import');
    await importFile(new File([buf], `${b.title}.${ext}`));
    result.books++;
  }

  for (const v of vocab) {
    const cur = await idb.get<VocabEntry>(STORES.vocab, v.id);
    if (!cur || (v.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
      await idb.put(STORES.vocab, v);
      result.vocab++;
    }
  }
  for (const log of reviewLogs) {
    const cur = await idb.get<ReviewLog>(STORES.reviewLogs, log.id);
    if (!cur) {
      await idb.put(STORES.reviewLogs, log);
      result.reviewLogs++;
    }
  }
  for (const h of highlights) {
    const cur = await idb.get<Highlight>(STORES.highlights, h.id);
    if (!cur || (h.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
      await idb.put(STORES.highlights, h);
      result.highlights++;
    }
  }
  for (const p of progress) {
    const cur = await idb.get<ReadingProgress>(STORES.progress, p.bookId);
    if (!cur || p.updatedAt > cur.updatedAt) {
      await idb.put(STORES.progress, p);
      result.progress++;
    }
  }

  return result;
}
