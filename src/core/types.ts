/** 当前支持的正文格式。PDF 已移除，不再进入导入和阅读链路。 */
export const BOOK_FORMATS = ['epub', 'txt', 'md', 'html', 'fb2'] as const;
export type BookFormat = (typeof BOOK_FORMATS)[number];

/**
 * 旧版本可能已在 IndexedDB 中留下 PDF 书籍记录。
 * 这些记录只用于识别和提示，不会被新代码当作可阅读书籍处理。
 */
export type StoredBookFormat = BookFormat | 'pdf';

export interface TocItem {
  label: string;
  chapterIndex: number;
  level: number;
}

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  format: StoredBookFormat;
  size: number;
  addedAt: number;
  lastOpenedAt?: number;
  language: string;
  publisher?: string;
  description?: string;
  cover?: Blob | null;
  chapterCount: number;
  wordCount: number;
  /** 主题色，用于无封面时的生成式封面 */
  hue: number;
}

export function isLegacyPdfBook(book: Pick<BookMeta, 'format'>): boolean {
  return String(book.format).toLowerCase() === 'pdf';
}

export interface Run {
  start: number;
  end: number;
  b?: 1;
  i?: 1;
}

export type Block =
  | { t: 'h'; level: number; text: string; runs?: Run[] }
  | { t: 'p'; text: string; runs?: Run[]; cls?: string }
  | { t: 'q'; text: string; runs?: Run[] }
  | { t: 'li'; text: string; runs?: Run[]; ordered?: boolean; depth?: number }
  | { t: 'pre'; text: string }
  | { t: 'img'; src: string; alt?: string }
  | { t: 'hr' };

export interface Chapter {
  id: string;
  title: string;
  blocks: Block[];
}

export interface ChapterBundle {
  bookId: string;
  chapters: Chapter[];
  toc: TocItem[];
}

export type BilingualMode = 'off' | 'sentence' | 'paragraph' | 'popup';

export interface ReadingProgress {
  bookId: string;
  chapterIndex: number;
  blockIndex: number;
  percent: number;
  updatedAt: number;
}

/** FSRS 卡片的记忆状态；旧 SM-2 卡片没有这个字段，第一次复习时自动迁移。 */
export interface FsrsCardState {
  stability: number;
  difficulty: number;
  /** 0 新词 / 1 学习中 / 2 复习中 / 3 重学中，对应 ts-fsrs State */
  state: number;
  scheduleStatus: 'new' | 'learning' | 'review' | 'relearning';
  lastReviewAt: number | null;
  scheduledDays: number;
  learningStep: number;
  version: 6;
}

export interface VocabEntry {
  id: string;
  lemma: string;
  surface: string;
  bookId?: string;
  bookTitle?: string;
  chapterTitle?: string;
  sentence?: string;
  sentenceZh?: string;
  ipa?: string;
  pos?: string;
  zh: string;
  en?: string;
  example?: string;
  exampleZh?: string;
  collocations?: string[];
  level?: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  /** SRS：due 是到期时间戳，interval 是当前调度间隔（天） */
  due: number;
  interval: number;
  /** 旧 SM-2 的难度因子，保留用于迁移旧卡片，不再参与新调度 */
  ease: number;
  reps: number;
  lapses: number;
  /** FSRS 状态；为空表示尚未用 FSRS 复习过 */
  fsrs?: FsrsCardState;
  suspended?: boolean;
  deleted?: boolean;
}

/** 一条不可变的复习日志，用于统计与以后做 FSRS 个性化参数优化。 */
export interface ReviewLog {
  id: string;
  vocabId: string;
  lemma: string;
  /** 对应四档评级 */
  rating: 'again' | 'hard' | 'good' | 'easy';
  /** 复习前的状态 */
  state: number;
  /** 本次复习后的间隔（天） */
  scheduledDays: number;
  /** 距上次复习经过的天数 */
  elapsedDays: number;
  stability: number;
  difficulty: number;
  due: number;
  reviewedAt: number;
}

export interface SrsSettings {
  /** 目标记忆率，0.90 表示希望复习时约 90% 能想起来 */
  desiredRetention: number;
  /** 最大间隔（天） */
  maximumInterval: number;
  /** 每轮最多复习多少张到期卡片 */
  reviewLimit: number;
  /** 每轮最多带入多少张新词 */
  newLimit: number;
}

export interface Highlight {
  id: string;
  bookId: string;
  bookTitle: string;
  chapterIndex: number;
  chapterTitle: string;
  blockIndex: number;
  sentIndex?: number;
  sentence: string;
  translated?: string;
  note?: string;
  color: 'yellow' | 'green' | 'blue' | 'rose';
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface AIProviderConfig {
  baseUrl: string;
  model: string;
}

export interface AIConfig {
  provider: string;
  baseUrl: string;
  model: string;
  /** 每个服务商上次使用的 Base URL / 模型，切换服务商时恢复，避免互相覆盖 */
  providerConfigs: Record<string, AIProviderConfig>;
  temperature: number;
  maxTokens: number;
  concurrency: number;
}

export interface ReaderSettings {
  theme: 'light' | 'sepia' | 'dark';
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  paragraphSpacing: number;
  measure: number;
  justify: boolean;
  hyphenate: boolean;
  bilingual: BilingualMode;
  autoTranslate: boolean;
  targetLang: 'zh-CN' | 'zh-TW' | 'en';
  showProgress: boolean;
}

export interface SyncConfig {
  enabled: boolean;
  kind: 'webdav' | 'folder';
  url: string;
  username: string;
  /** WebDAV 上的目标目录，例如 /BabelReader */
  remoteDir: string;
  /** 桌面端“本地文件夹”模式的根目录 */
  localFolder: string;
  syncBooks: boolean;
  autoSync: boolean;
  lastSyncAt: number;
}

export interface AppSettings {
  ai: AIConfig;
  reader: ReaderSettings;
  srs: SrsSettings;
  sync: SyncConfig;
  anki: AnkiConfig;
  ui: UISettings;
}

export interface AnkiConfig {
  deckName: string;
  noteType: string;
  templateId: string;
  customFront: string;
  customBack: string;
  customCss: string;
  includeSentence: boolean;
  includeBook: boolean;
}

export interface UISettings {
  libraryView: 'grid' | 'list';
  sidebarCollapsed: boolean;
}

export type ViewKey = 'library' | 'reader' | 'vocab' | 'review' | 'notes' | 'settings';

export interface ToastMsg {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}
