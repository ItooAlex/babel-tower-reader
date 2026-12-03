import { create } from 'zustand';
import type {
  AppSettings,
  BookMeta,
  Highlight,
  ReadingProgress,
  ReaderSettings,
  ToastMsg,
  ViewKey,
  VocabEntry,
} from '@/core/types';
import {
  DEFAULT_SETTINGS,
  deleteBook,
  listBooks,
  loadSettings,
  listProgress,
  listVocab,
  listHighlights,
  persistSettings,
} from '@/core/storage';
import { debounce } from '@/core/util';
import { isLegacyPdfBook } from '@/core/types';
import { aiKeyFor, clearSecret, hasSecret, initSecrets, setSecret, SYNC_PASSWORD_KEY } from '@/core/secrets';
import { initSrs } from '@/core/srs';

interface AppState {
  ready: boolean;
  view: ViewKey;
  bookId: string | null;
  settings: AppSettings;
  books: BookMeta[];
  progress: Record<string, ReadingProgress>;
  vocab: VocabEntry[];
  highlights: Highlight[];
  toasts: ToastMsg[];
  jump: { bookId: string; chapterIndex: number; blockIndex: number } | null;
  hasApiKey: boolean;
  hasSyncPassword: boolean;

  init: () => Promise<void>;
  setView: (v: ViewKey) => void;
  openBook: (id: string) => void;
  openBookAt: (bookId: string, chapterIndex: number, blockIndex: number) => void;
  clearJump: () => void;
  closeBook: () => void;
  updateSettings: (fn: (s: AppSettings) => void) => void;
  /** 从 IndexedDB 重新读取设置（备份恢复后使用），并重建 FSRS 调度器 */
  reloadSettings: () => Promise<void>;
  updateReader: (patch: Partial<ReaderSettings>) => void;
  /** 跳过 350ms 防抖，立即把当前设置写入 IndexedDB */
  flushSettings: () => Promise<void>;
  refreshKeyPresence: () => Promise<void>;
  saveApiKey: (value: string) => Promise<void>;
  clearApiKey: () => Promise<void>;
  saveSyncPassword: (value: string) => Promise<void>;
  refreshLibrary: () => Promise<void>;
  refreshVocab: () => Promise<void>;
  refreshHighlights: () => Promise<void>;
  removeBook: (id: string) => Promise<void>;
  toast: (text: string, kind?: ToastMsg['kind']) => void;
  dismissToast: (id: number) => void;
}

const persist = debounce((s: AppSettings) => {
  void persistSettings(s);
}, 350);

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  view: 'library',
  bookId: null,
  settings: structuredClone(DEFAULT_SETTINGS),
  books: [],
  progress: {},
  vocab: [],
  highlights: [],
  toasts: [],
  jump: null,
  hasApiKey: false,
  hasSyncPassword: false,

  async init() {
    await initSecrets();
    const [settings, books, progressList, vocab, highlights] = await Promise.all([
      loadSettings(),
      listBooks(),
      listProgress(),
      listVocab(),
      listHighlights(),
    ]);
    const [hasApiKey, hasSyncPassword] = await Promise.all([
      hasSecret(aiKeyFor(settings.ai.provider)),
      hasSecret(SYNC_PASSWORD_KEY),
    ]);
    // 调度器必须在 UI 挂载前就绪，复习按钮才能同步显示四档间隔。
    await initSrs(settings.srs);
    const progress: Record<string, ReadingProgress> = {};
    for (const p of progressList) progress[p.bookId] = p;
    set({ settings, books, progress, vocab, highlights, hasApiKey, hasSyncPassword, ready: true });
    applyTheme(settings.reader.theme);
  },

  setView(v) {
    set({ view: v, bookId: v === 'reader' ? get().bookId : null });
  },

  openBook(id) {
    const book = get().books.find((b) => b.id === id);
    if (book && isLegacyPdfBook(book)) {
      get().toast('PDF 格式已不再支持；请从书架移除，或转换为 EPUB/TXT 后再导入。', 'info');
      return;
    }
    set({ view: 'reader', bookId: id, jump: null });
  },

  openBookAt(bookId, chapterIndex, blockIndex) {
    const book = get().books.find((b) => b.id === bookId);
    if (book && isLegacyPdfBook(book)) {
      get().toast('PDF 格式已不再支持；这条摘录无法再定位到原文。', 'info');
      return;
    }
    set({ view: 'reader', bookId, jump: { bookId, chapterIndex, blockIndex } });
  },

  clearJump() {
    set({ jump: null });
  },

  closeBook() {
    set({ view: 'library', bookId: null });
  },

  updateSettings(fn) {
    const prevSrs = JSON.stringify(get().settings.srs);
    const next = structuredClone(get().settings);
    fn(next);
    set({ settings: next });
    persist(next);
    if (JSON.stringify(next.srs) !== prevSrs) {
      // 目标记忆率/上限变化后重建调度器；失败时保留旧调度器，下一次改设置会重试。
      void initSrs(next.srs).catch((e) => {
        get().toast(e instanceof Error ? e.message : 'FSRS 配置更新失败', 'error');
      });
    }
  },

  updateReader(patch) {
    get().updateSettings((s) => Object.assign(s.reader, patch));
  },

  async flushSettings() {
    persist.cancel();
    await persistSettings(get().settings);
  },

  async reloadSettings() {
    // 丢弃恢复前尚未落盘的旧设置，避免防抖回调把刚恢复的 srs 覆盖回去。
    persist.cancel();
    const settings = await loadSettings();
    set({ settings });
    await initSrs(settings.srs);
    applyTheme(settings.reader.theme);
  },

  async refreshKeyPresence() {
    const provider = get().settings.ai.provider;
    const [hasApiKey, hasSyncPassword] = await Promise.all([
      hasSecret(aiKeyFor(provider)),
      hasSecret(SYNC_PASSWORD_KEY),
    ]);
    // 快速切换服务商时，旧请求可能后返回，不能把旧 provider 的状态盖到新 provider 上。
    if (get().settings.ai.provider !== provider) return;
    set({ hasApiKey, hasSyncPassword });
  },

  async saveApiKey(value) {
    const provider = get().settings.ai.provider;
    const key = value.trim();
    // API Key 是立即写库的；先把同一屏里刚改的 Base URL/模型刷盘，
    // 否则用户点“保存”后立刻关闭应用会出现“只有 Key 保存了”。
    await get().flushSettings();
    await setSecret(aiKeyFor(provider), key);
    if (get().settings.ai.provider === provider) set({ hasApiKey: key.length > 0 });
  },

  async clearApiKey() {
    const provider = get().settings.ai.provider;
    await clearSecret(aiKeyFor(provider));
    if (get().settings.ai.provider === provider) set({ hasApiKey: false });
  },

  async saveSyncPassword(value) {
    await setSecret(SYNC_PASSWORD_KEY, value);
    set({ hasSyncPassword: value.length > 0 });
  },

  async refreshLibrary() {
    const [books, progressList] = await Promise.all([listBooks(), listProgress()]);
    const progress: Record<string, ReadingProgress> = {};
    for (const p of progressList) progress[p.bookId] = p;
    set({ books, progress });
  },

  async refreshVocab() {
    set({ vocab: await listVocab() });
  },

  async refreshHighlights() {
    set({ highlights: await listHighlights() });
  },

  async removeBook(id) {
    await deleteBook(id);
    await get().refreshLibrary();
  },

  toast(text, kind = 'info') {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    set({ toasts: [...get().toasts, { id, text, kind }] });
    setTimeout(() => get().dismissToast(id), 3600);
  },

  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));

export function applyTheme(theme: 'light' | 'sepia' | 'dark') {
  const root = document.documentElement;
  root.dataset.theme = theme;
  const dark = theme === 'dark';
  window.babel?.setTheme?.(dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#12100E' : theme === 'sepia' ? '#EFE3CD' : '#F6F1E7');
}
