import { idb, runTransaction, STORES } from '@/core/idb';
import type {
  AnkiConfig,
  AppSettings,
  BookMeta,
  ChapterBundle,
  FsrsCardState,
  Highlight,
  ReaderSettings,
  ReadingProgress,
  ReviewLog,
  SrsSettings,
  SyncConfig,
  VocabEntry,
  AIConfig,
  AIProviderConfig,
} from '@/core/types';
import { uid } from '@/core/util';
import { releaseBookAssets } from '@/core/assets';
import { PROVIDERS } from '@/core/ai/providers';

/* ------------------------------------------------------------------ books */

export async function listBooks(): Promise<BookMeta[]> {
  const books = await idb.getAll<BookMeta>(STORES.books);
  return books.sort((a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt));
}

export async function getBook(id: string): Promise<BookMeta | undefined> {
  return idb.get<BookMeta>(STORES.books, id);
}

export async function saveBook(meta: BookMeta, bundle: ChapterBundle, raw: ArrayBuffer, ext: string): Promise<void> {
  await idb.put(STORES.books, meta);
  await idb.put(STORES.contents, bundle);
  await idb.put(STORES.files, new Blob([raw]), `raw:${meta.id}`);
  await idb.put(STORES.files, ext, `ext:${meta.id}`);
}

export async function getBundle(bookId: string): Promise<ChapterBundle | undefined> {
  return idb.get<ChapterBundle>(STORES.contents, bookId);
}

export async function getRawFile(bookId: string): Promise<Blob | undefined> {
  return idb.get<Blob>(STORES.files, `raw:${bookId}`);
}

export async function getBookExt(bookId: string): Promise<string> {
  return (await idb.get<string>(STORES.files, `ext:${bookId}`)) ?? 'epub';
}

export async function touchBook(bookId: string): Promise<void> {
  const b = await getBook(bookId);
  if (b) await idb.put(STORES.books, { ...b, lastOpenedAt: Date.now() });
}

export async function deleteBook(bookId: string): Promise<void> {
  const bundle = await getBundle(bookId);
  if (bundle) {
    for (const ch of bundle.chapters) {
      for (const b of ch.blocks) {
        if (b.t === 'img' && b.src.startsWith('asset:')) await idb.del(STORES.files, `asset:${bookId}::${b.src.slice(6)}`);
      }
    }
  }
  await idb.del(STORES.books, bookId);
  await idb.del(STORES.contents, bookId);
  await idb.del(STORES.progress, bookId);
  await idb.del(STORES.files, `raw:${bookId}`);
  await idb.del(STORES.files, `ext:${bookId}`);
  releaseBookAssets(bookId);
}

/* --------------------------------------------------------------- progress */

export async function getProgress(bookId: string): Promise<ReadingProgress | undefined> {
  return idb.get<ReadingProgress>(STORES.progress, bookId);
}

export async function listProgress(): Promise<ReadingProgress[]> {
  return idb.getAll<ReadingProgress>(STORES.progress);
}

export async function saveProgress(p: ReadingProgress): Promise<void> {
  await idb.put(STORES.progress, p);
}

/* ------------------------------------------------------------------ vocab */

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 兼容旧备份、旧同步状态和手工写库的数据；坏掉的 FSRS 字段直接丢弃。 */
function normalizeFsrs(raw: unknown): FsrsCardState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as Partial<FsrsCardState>;
  const states = new Set(['new', 'learning', 'review', 'relearning']);
  if (
    !Number.isFinite(f.stability) ||
    !Number.isFinite(f.difficulty) ||
    !Number.isInteger(f.state) ||
    (f.state ?? -1) < 0 ||
    (f.state ?? 4) > 3 ||
    !states.has(String(f.scheduleStatus)) ||
    !Number.isFinite(f.scheduledDays) ||
    !Number.isInteger(f.learningStep)
  ) {
    return undefined;
  }
  return {
    stability: Math.min(36500, Math.max(0.01, Number(f.stability))),
    difficulty: Math.min(10, Math.max(1, Number(f.difficulty))),
    state: Number(f.state),
    scheduleStatus: f.scheduleStatus as FsrsCardState['scheduleStatus'],
    lastReviewAt: typeof f.lastReviewAt === 'number' && Number.isFinite(f.lastReviewAt) ? f.lastReviewAt : null,
    scheduledDays: Math.min(36500, Math.max(0, Number(f.scheduledDays))),
    learningStep: Math.max(0, Number(f.learningStep)),
    version: 6,
  };
}

export function isVocabLike(v: unknown): v is VocabEntry {
  if (!v || typeof v !== 'object') return false;
  const x = v as Partial<VocabEntry>;
  return typeof x.id === 'string' && x.id.length > 0 && typeof x.lemma === 'string' && typeof x.zh === 'string';
}

export function normalizeVocab(v: VocabEntry): VocabEntry {
  const createdAt = finite(v.createdAt, Date.now());
  return {
    ...v,
    tags: Array.isArray(v.tags) ? v.tags : [],
    createdAt,
    updatedAt: finite(v.updatedAt, createdAt),
    due: finite(v.due, createdAt),
    interval: Math.max(0, finite(v.interval, 0)),
    ease: finite(v.ease, 2.5),
    reps: Math.max(0, Math.floor(finite(v.reps, 0))),
    lapses: Math.max(0, Math.floor(finite(v.lapses, 0))),
    fsrs: normalizeFsrs(v.fsrs),
  };
}

export async function listVocab(): Promise<VocabEntry[]> {
  const all = await idb.getAll<VocabEntry>(STORES.vocab);
  return all
    .filter((v) => !v.deleted && isVocabLike(v))
    .map(normalizeVocab)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function findVocab(lemma: string): Promise<VocabEntry | undefined> {
  const all = await idb.getAll<VocabEntry>(STORES.vocab);
  return all
    .filter((v) => !v.deleted && isVocabLike(v))
    .map(normalizeVocab)
    .find((v) => v.lemma.toLowerCase() === lemma.toLowerCase());
}

export async function saveVocab(entry: VocabEntry): Promise<void> {
  await idb.put(STORES.vocab, entry);
}

/** 复习结果和日志必须落在同一个事务里：不能出现复习已生效、日志永久缺失的半成功状态。 */
export async function saveReview(entry: VocabEntry, log: ReviewLog): Promise<void> {
  await runTransaction([STORES.vocab, STORES.reviewLogs], 'readwrite', (tx) => {
    tx.objectStore(STORES.vocab).put(entry);
    tx.objectStore(STORES.reviewLogs).put(log);
  });
}

export async function listReviewLogs(vocabId?: string): Promise<ReviewLog[]> {
  const rows = await idb.getAll<ReviewLog>(STORES.reviewLogs);
  return rows
    .filter((r) => !vocabId || r.vocabId === vocabId)
    .filter((r) => typeof r.id === 'string' && typeof r.reviewedAt === 'number')
    .sort((a, b) => b.reviewedAt - a.reviewedAt);
}

export async function removeVocab(id: string): Promise<void> {
  const e = await idb.get<VocabEntry>(STORES.vocab, id);
  if (e) await idb.put(STORES.vocab, { ...e, deleted: true, updatedAt: Date.now() });
}

export function newVocab(partial: Partial<VocabEntry> & { lemma: string; zh: string }): VocabEntry {
  const now = Date.now();
  return {
    id: uid('v_'),
    surface: partial.lemma,
    tags: [],
    createdAt: now,
    updatedAt: now,
    due: now,
    interval: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    ...partial,
  };
}

/* ------------------------------------------------------------- highlights */

export async function listHighlights(bookId?: string): Promise<Highlight[]> {
  const all = await idb.getAll<Highlight>(STORES.highlights);
  return all.filter((h) => !h.deleted && (!bookId || h.bookId === bookId)).sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveHighlight(h: Highlight): Promise<void> {
  await idb.put(STORES.highlights, h);
  void h;
}

export async function removeHighlight(id: string): Promise<void> {
  const h = await idb.get<Highlight>(STORES.highlights, id);
  if (h) await idb.put(STORES.highlights, { ...h, deleted: true, updatedAt: Date.now() });
}

/* --------------------------------------------------------------- settings */

export const DEFAULT_AI: AIConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  providerConfigs: {},
  temperature: 0.3,
  maxTokens: 2048,
  concurrency: 4,
};

export const DEFAULT_READER: ReaderSettings = {
  theme: 'light',
  fontFamily: 'serif',
  fontSize: 19,
  lineHeight: 1.72,
  letterSpacing: 0.005,
  paragraphSpacing: 0.9,
  measure: 680,
  justify: true,
  hyphenate: true,
  bilingual: 'sentence',
  autoTranslate: true,
  targetLang: 'zh-CN',
  showProgress: true,
};

export const DEFAULT_SYNC: SyncConfig = {
  enabled: false,
  kind: 'webdav',
  url: '',
  username: '',
  remoteDir: '/BabelReader',
  localFolder: '',
  syncBooks: false,
  autoSync: true,
  lastSyncAt: 0,
};

export const DEFAULT_ANKI: AnkiConfig = {
  deckName: 'Babel::生词',
  noteType: 'Babel 生词',
  templateId: 'context',
  customFront: '',
  customBack: '',
  customCss: '',
  includeSentence: true,
  includeBook: true,
};

export const DEFAULT_SRS: SrsSettings = {
  desiredRetention: 0.9,
  maximumInterval: 3650,
  reviewLimit: 50,
  newLimit: 20,
};

/** 同时用于设置迁移与备份恢复，避免把 0、NaN 或超大值带进调度器。 */
export function normalizeSrsSettings(raw: unknown): SrsSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<SrsSettings>) : {};
  const retention = finite(obj.desiredRetention, DEFAULT_SRS.desiredRetention);
  const maximum = finite(obj.maximumInterval, DEFAULT_SRS.maximumInterval);
  const reviewLimit = finite(obj.reviewLimit, DEFAULT_SRS.reviewLimit);
  const newLimit = finite(obj.newLimit, DEFAULT_SRS.newLimit);
  return {
    desiredRetention: Math.min(0.97, Math.max(0.8, retention)),
    maximumInterval: Math.round(Math.min(36500, Math.max(30, maximum))),
    reviewLimit: Math.round(Math.min(200, Math.max(1, reviewLimit))),
    newLimit: Math.round(Math.min(100, Math.max(0, newLimit))),
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  ai: DEFAULT_AI,
  reader: DEFAULT_READER,
  srs: DEFAULT_SRS,
  sync: DEFAULT_SYNC,
  anki: DEFAULT_ANKI,
  ui: { libraryView: 'grid', sidebarCollapsed: false },
};

export async function loadSettings(): Promise<AppSettings> {
  const rec = await idb.get<{ key: string; value: AppSettings }>(STORES.settings, 'app');
  if (!rec?.value) return structuredClone(DEFAULT_SETTINGS);
  // 兼容 v1：凭据曾经混在 settings 里。这里主动剥掉，避免任何一次
  // persistSettings 把旧明文字段又写回去（迁移逻辑在 secrets.ts）。
  const ai = { ...DEFAULT_AI, ...(rec.value.ai ?? {}) } as AIConfig;
  delete (ai as AIConfig & { apiKey?: string }).apiKey;
  // v1.0.3 之前 baseUrl/model 是全局单值；切换服务商会把它们覆盖掉。
  // 升级时把当前值归入当前服务商，之后每个服务商各存一份。
  const profiles: Record<string, AIProviderConfig> = {};
  const knownProviders = new Set(PROVIDERS.map((p) => p.id));
  const rawProfiles = (ai as Partial<AIConfig>).providerConfigs;
  if (rawProfiles && typeof rawProfiles === 'object' && !Array.isArray(rawProfiles)) {
    for (const [key, value] of Object.entries(rawProfiles)) {
      if (!knownProviders.has(key) || !value || typeof value !== 'object') continue;
      const item = value as Partial<AIProviderConfig>;
      profiles[key] = {
        baseUrl: typeof item.baseUrl === 'string' ? item.baseUrl : '',
        model: typeof item.model === 'string' ? item.model : '',
      };
    }
  }
  const configuredProvider = typeof ai.provider === 'string' && ai.provider ? ai.provider : DEFAULT_AI.provider;
  const activeProvider = knownProviders.has(configuredProvider) ? configuredProvider : DEFAULT_AI.provider;
  const activeBase = typeof ai.baseUrl === 'string' ? ai.baseUrl : '';
  const activeModel = typeof ai.model === 'string' ? ai.model : '';
  if (!knownProviders.has(configuredProvider)) {
    ai.baseUrl = DEFAULT_AI.baseUrl;
    ai.model = DEFAULT_AI.model;
  }
  if (!profiles[activeProvider] || (!profiles[activeProvider].baseUrl && !profiles[activeProvider].model)) {
    profiles[activeProvider] = {
      baseUrl: configuredProvider === activeProvider ? activeBase : DEFAULT_AI.baseUrl,
      model: configuredProvider === activeProvider ? activeModel : DEFAULT_AI.model,
    };
  }
  ai.provider = activeProvider;
  ai.baseUrl = profiles[activeProvider]?.baseUrl ?? DEFAULT_AI.baseUrl;
  ai.model = profiles[activeProvider]?.model ?? DEFAULT_AI.model;
  ai.providerConfigs = profiles;
  // 兼容 v1/v1.0.1：旧字段 folder 同时承载“WebDAV 目录”和“本地文件夹”，
  // 现在拆成 remoteDir / localFolder，按 kind 归位，避免切换模式时互相污染。
  const rawSync = (rec.value.sync ?? {}) as Partial<SyncConfig> & { folder?: string; password?: string };
  const legacyFolder = typeof rawSync.folder === 'string' ? rawSync.folder : '';
  const kind: SyncConfig['kind'] = rawSync.kind === 'folder' ? 'folder' : 'webdav';
  const sync: SyncConfig = {
    ...DEFAULT_SYNC,
    ...rawSync,
    kind,
    remoteDir: rawSync.remoteDir || (kind === 'webdav' ? legacyFolder || DEFAULT_SYNC.remoteDir : DEFAULT_SYNC.remoteDir),
    localFolder: rawSync.localFolder || (kind === 'folder' ? legacyFolder : ''),
  };
  delete (sync as SyncConfig & { password?: string }).password;
  delete (sync as SyncConfig & { folder?: string }).folder;
  return {
    ...DEFAULT_SETTINGS,
    ...rec.value,
    ai,
    reader: { ...DEFAULT_READER, ...rec.value.reader },
    srs: normalizeSrsSettings(rec.value.srs),
    sync,
    anki: { ...DEFAULT_ANKI, ...rec.value.anki },
    ui: { ...DEFAULT_SETTINGS.ui, ...rec.value.ui },
  };
}

export async function persistSettings(value: AppSettings): Promise<void> {
  await idb.put(STORES.settings, { key: 'app', value });
}

/* ------------------------------------------------------------------- misc */

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const rec = await idb.get<{ key: string; value: T }>(STORES.meta, key);
  return rec?.value ?? fallback;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  await idb.put(STORES.meta, { key, value });
}

export async function deviceId(): Promise<string> {
  let id = await getMeta<string>('deviceId', '');
  if (!id) {
    id = uid('dev_');
    await setMeta('deviceId', id);
  }
  return id;
}
