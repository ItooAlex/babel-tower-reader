import { idb, STORES } from '@/core/idb';
import type { BookMeta, Highlight, ReadingProgress, ReviewLog, SyncConfig, VocabEntry } from '@/core/types';
import { isLegacyPdfBook } from '@/core/types';
import { deviceId, getBookExt, getRawFile, isVocabLike, normalizeVocab } from '@/core/storage';
import { platform } from '@/core/util';
import { makeStore } from './webdav';
import { getSecret, hasSecret, SYNC_PASSWORD_KEY } from '@/core/secrets';

export interface SyncState {
  version: 1;
  deviceId: string;
  exportedAt: number;
  progress: ReadingProgress[];
  vocab: VocabEntry[];
  /** 复习日志只追加，按 id 合并；旧客户端会忽略这个字段 */
  reviewLogs?: ReviewLog[];
  highlights: Highlight[];
  books?: (Omit<BookMeta, 'cover'> & { coverB64?: string | null })[];
}

function remoteArray(value: unknown, label: string): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`云端状态损坏：${label} 必须是数组`);
  return value;
}

/** 远端 state.json 是不可信输入；先归一化，再合并/落库。 */
export function normalizeSyncState(raw: unknown): SyncState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('云端状态损坏：state.json 不是对象');
  const obj = raw as Record<string, unknown>;
  const vocab = remoteArray(obj.vocab, 'vocab').map((v, i) => {
    if (!isVocabLike(v)) throw new Error(`云端状态损坏：vocab[${i}] 缺少 id/lemma/zh`);
    return normalizeVocab(v);
  });
  const progress = remoteArray(obj.progress, 'progress').map((p, i) => {
    const rec = p && typeof p === 'object' ? (p as Partial<ReadingProgress>) : null;
    if (!rec || typeof rec.bookId !== 'string' || !rec.bookId || !Number.isFinite(rec.updatedAt)) {
      throw new Error(`云端状态损坏：progress[${i}] 缺少 bookId/updatedAt`);
    }
    return rec as ReadingProgress;
  });
  const highlights = remoteArray(obj.highlights, 'highlights').map((h, i) => {
    const rec = h && typeof h === 'object' ? (h as Partial<Highlight>) : null;
    if (!rec || typeof rec.id !== 'string' || !rec.id || typeof rec.bookId !== 'string' || !rec.bookId) {
      throw new Error(`云端状态损坏：highlights[${i}] 缺少 id/bookId`);
    }
    return rec as Highlight;
  });
  const reviewLogs = remoteArray(obj.reviewLogs, 'reviewLogs').filter((log): log is ReviewLog => {
    if (!log || typeof log !== 'object') return false;
    const x = log as Partial<ReviewLog>;
    return typeof x.id === 'string' && Number.isFinite(x.reviewedAt);
  });
  const books = remoteArray(obj.books, 'books')
    .filter((b): b is Omit<BookMeta, 'cover'> & { coverB64?: string | null } => {
      if (!b || typeof b !== 'object') return false;
      const x = b as Partial<BookMeta>;
      return typeof x.id === 'string' && x.id.length > 0 && typeof x.title === 'string';
    })
    .filter((b) => !isLegacyPdfBook(b as BookMeta));

  return {
    version: 1,
    deviceId: typeof obj.deviceId === 'string' ? obj.deviceId : 'remote',
    exportedAt: Number.isFinite(obj.exportedAt) ? Number(obj.exportedAt) : 0,
    progress,
    vocab,
    reviewLogs,
    highlights,
    books,
  };
}

export async function collectState(includeBooks: boolean): Promise<SyncState> {
  const [rawProgress, rawVocab, rawReviewLogs, rawHighlights, books] = await Promise.all([
    idb.getAll<ReadingProgress>(STORES.progress),
    idb.getAll<VocabEntry>(STORES.vocab),
    idb.getAll<ReviewLog>(STORES.reviewLogs),
    idb.getAll<Highlight>(STORES.highlights),
    includeBooks ? idb.getAll<BookMeta>(STORES.books) : Promise.resolve([] as BookMeta[]),
  ]);
  // 本地可能残留旧版本/坏写入的记录；上传前同样要过滤，不能把本地脏数据重新推回云端。
  const progress = rawProgress.filter((p) => !!p && typeof p.bookId === 'string' && Number.isFinite(p.updatedAt));
  const vocab = rawVocab.filter(isVocabLike).map(normalizeVocab);
  const reviewLogs = rawReviewLogs.filter((log) => !!log && typeof log.id === 'string' && Number.isFinite(log.reviewedAt));
  const highlights = rawHighlights.filter((h) => !!h && typeof h.id === 'string' && typeof h.bookId === 'string');

  return {
    version: 1,
    deviceId: await deviceId(),
    exportedAt: Date.now(),
    progress,
    vocab,
    reviewLogs,
    highlights,
    books: includeBooks
      ? books
          .filter((b) => !isLegacyPdfBook(b))
          .map((b) => {
            const { cover, ...rest } = b;
            return rest;
          })
      : undefined,
  };
}

function mergeById<T extends { id?: string; bookId?: string; updatedAt?: number; createdAt?: number }>(a: T[], b: T[], keyOf: (x: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of Array.isArray(a) ? a : []) map.set(keyOf(item), item);
  for (const item of Array.isArray(b) ? b : []) {
    const k = keyOf(item);
    const cur = map.get(k);
    if (!cur) map.set(k, item);
    else {
      const ta = cur.updatedAt ?? cur.createdAt ?? 0;
      const tb = item.updatedAt ?? item.createdAt ?? 0;
      if (tb > ta) map.set(k, item);
    }
  }
  return Array.from(map.values());
}

export function mergeStates(local: SyncState, remote: SyncState | null): SyncState {
  if (!remote) {
    return { ...local, exportedAt: Date.now(), books: local.books?.filter((b) => !isLegacyPdfBook(b)) };
  }
  const localBooks = local.books?.filter((b) => !isLegacyPdfBook(b));
  const remoteBooks = remote.books?.filter((b) => !isLegacyPdfBook(b));
  return {
    version: 1,
    deviceId: local.deviceId,
    exportedAt: Date.now(),
    progress: mergeById(local.progress, Array.isArray(remote.progress) ? remote.progress : [], (x) => x.bookId),
    vocab: mergeById(local.vocab, Array.isArray(remote.vocab) ? remote.vocab : [], (x) => x.id),
    reviewLogs: mergeById(
      Array.isArray(local.reviewLogs) ? local.reviewLogs : [],
      Array.isArray(remote.reviewLogs) ? remote.reviewLogs : [],
      (x) => x.id,
    ),
    highlights: mergeById(local.highlights, Array.isArray(remote.highlights) ? remote.highlights : [], (x) => x.id),
    books: localBooks ? mergeById(localBooks, Array.isArray(remoteBooks) ? remoteBooks : [], (x) => x.id) : remoteBooks,
  };
}

export async function applyState(state: SyncState): Promise<{ vocab: number; reviewLogs: number; progress: number; highlights: number }> {
  let vocab = 0;
  let reviewLogs = 0;
  let progress = 0;
  let highlights = 0;
  const stateVocab = (Array.isArray(state.vocab) ? state.vocab : []).filter(isVocabLike).map(normalizeVocab);
  const stateProgress = (Array.isArray(state.progress) ? state.progress : []).filter(
    (p): p is ReadingProgress => !!p && typeof p.bookId === 'string' && Number.isFinite(p.updatedAt),
  );
  const stateHighlights = (Array.isArray(state.highlights) ? state.highlights : []).filter(
    (h): h is Highlight => !!h && typeof h.id === 'string' && typeof h.bookId === 'string',
  );
  const stateLogs = (Array.isArray(state.reviewLogs) ? state.reviewLogs : []).filter(
    (log): log is ReviewLog => !!log && typeof log.id === 'string' && Number.isFinite(log.reviewedAt),
  );

  for (const v of stateVocab) {
    const cur = await idb.get<VocabEntry>(STORES.vocab, v.id);
    if (!cur || (v.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
      await idb.put(STORES.vocab, v);
      vocab++;
    }
  }
  for (const log of stateLogs) {
    const cur = await idb.get<ReviewLog>(STORES.reviewLogs, log.id);
    if (!cur) {
      await idb.put(STORES.reviewLogs, log);
      reviewLogs++;
    }
  }
  for (const p of stateProgress) {
    const cur = await idb.get<ReadingProgress>(STORES.progress, p.bookId);
    if (!cur || p.updatedAt > cur.updatedAt) {
      await idb.put(STORES.progress, p);
      progress++;
    }
  }
  for (const h of stateHighlights) {
    const cur = await idb.get<Highlight>(STORES.highlights, h.id);
    if (!cur || (h.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
      await idb.put(STORES.highlights, h);
      highlights++;
    }
  }
  return { vocab, reviewLogs, progress, highlights };
}

export interface SyncResult {
  ok: boolean;
  message: string;
  pulled: number;
  pushedBooks: number;
  pulledBooks: number;
}

function isSafeRemoteName(name: string): boolean {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('\0') &&
    !name.includes('..')
  );
}

export async function performSync(cfg: SyncConfig, onLog?: (s: string) => void): Promise<SyncResult> {
  if (!cfg.enabled) throw new Error('同步未启用，请先在设置中打开');
  const password = !platform.isElectron && cfg.kind === 'webdav' ? await getSecret(SYNC_PASSWORD_KEY) : '';
  const store = await makeStore(cfg, password);
  onLog?.('连接中…');
  await store.test();

  onLog?.('读取云端状态…');
  const remoteText = await store.getText('state.json');
  let remote: SyncState | null = null;
  if (remoteText) {
    try {
      remote = normalizeSyncState(JSON.parse(remoteText));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`云端状态无法解析，已停止本次同步以免覆盖远端：${msg}`);
    }
  }

  onLog?.('合并本地与云端…');
  const local = await collectState(!!cfg.syncBooks);
  const merged = mergeStates(local, remote);
  const applied = await applyState(merged);

  onLog?.('上传合并结果…');
  await store.putText('state.json', JSON.stringify(merged));

  let pushedBooks = 0;
  let pulledBooks = 0;

  if (cfg.syncBooks) {
    onLog?.('同步书籍文件…');
    const remoteFiles = await store.list('books');
    const remoteNames = new Set(remoteFiles.map((f) => f.name));
    const localBooks = (await idb.getAll<BookMeta>(STORES.books)).filter((b) => !isLegacyPdfBook(b));

    for (const book of localBooks) {
      const ext = await getBookExt(book.id);
      const name = `${book.id}.${ext}`;
      if (!remoteNames.has(name)) {
        const blob = await getRawFile(book.id);
        if (blob) {
          await store.putBlob(`books/${name}`, blob);
          pushedBooks++;
        }
      }
    }

    const knownIds = new Set(localBooks.map((b) => b.id));
    for (const f of remoteFiles) {
      if (!isSafeRemoteName(f.name)) continue;
      const dot = f.name.lastIndexOf('.');
      const id = dot > 0 ? f.name.slice(0, dot) : f.name;
      const ext = dot > 0 ? f.name.slice(dot + 1).toLowerCase() : '';
      // 远端可能残留旧版本上传的 PDF；不再把它导入成新书。
      if (ext === 'pdf') continue;
      if (!id || knownIds.has(id)) continue;
      const blob = await store.getBlob(`books/${f.name}`);
      if (!blob) continue;
      try {
        const { importFile } = await import('@/core/import');
        await importFile(new File([blob], `${id}.${ext || 'epub'}`));
        pulledBooks++;
      } catch {
        /* 单个文件失败不影响整体 */
      }
    }
  }

  const total = applied.vocab + applied.reviewLogs + applied.progress + applied.highlights;
  return {
    ok: true,
    message: `同步完成：更新 ${total} 条记录${pushedBooks ? `，上传 ${pushedBooks} 本书` : ''}${pulledBooks ? `，下载 ${pulledBooks} 本书` : ''}`,
    pulled: total,
    pushedBooks,
    pulledBooks,
  };
}

/**
 * 启动时自动同步：只有“启用 + 自动 + 配置完整 + 距上次超过 30 分钟”才触发。
 * 不抛配置错误，避免未配置的用户每次启动都看到红色提示。
 */
export async function autoSyncIfDue(cfg: SyncConfig): Promise<SyncResult | null> {
  if (!cfg.enabled || !cfg.autoSync) return null;
  if (cfg.kind === 'folder') {
    if (platform.isAndroid || !cfg.localFolder.trim()) return null;
  } else {
    if (!cfg.url.trim() || !cfg.username.trim()) return null;
    if (!(await hasSecret(SYNC_PASSWORD_KEY))) return null;
  }
  if (cfg.lastSyncAt && Date.now() - cfg.lastSyncAt < 30 * 60 * 1000) return null;
  return performSync(cfg);
}

export async function testStore(cfg: SyncConfig): Promise<void> {
  const password = !platform.isElectron && cfg.kind === 'webdav' ? await getSecret(SYNC_PASSWORD_KEY) : '';
  const store = await makeStore(cfg, password);
  await store.test();
}
