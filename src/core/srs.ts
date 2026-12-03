import { DefaultScheduler, Rating, State } from 'ts-fsrs';
import type { FsrsCardState, ReviewLog, SrsSettings, VocabEntry } from '@/core/types';
import { uid } from '@/core/util';

export type Grade = 'again' | 'hard' | 'good' | 'easy';

const DAY = 86_400_000;
const MIN = 60_000;
const FSRS_VERSION = 6 as const;

const DEFAULT_CONFIG: SrsSettings = {
  desiredRetention: 0.9,
  maximumInterval: 3650,
  reviewLimit: 50,
  newLimit: 20,
};

const RATING: Record<Grade, number> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

const STATE_LABEL: Record<number, string> = {
  [State.New]: '新词',
  [State.Learning]: '学习中',
  [State.Review]: '复习中',
  [State.Relearning]: '重学中',
};

type Scheduler = any;

let scheduler: Scheduler | null = null;
let initSequence = 0;
let activeConfig: SrsSettings = { ...DEFAULT_CONFIG };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeConfig(raw?: Partial<SrsSettings> | null): SrsSettings {
  return {
    desiredRetention: clamp(Number(raw?.desiredRetention ?? DEFAULT_CONFIG.desiredRetention), 0.8, 0.97),
    maximumInterval: Math.round(clamp(Number(raw?.maximumInterval ?? DEFAULT_CONFIG.maximumInterval), 30, 36500)),
    reviewLimit: Math.round(clamp(Number(raw?.reviewLimit ?? DEFAULT_CONFIG.reviewLimit), 1, 200)),
    newLimit: Math.round(clamp(Number(raw?.newLimit ?? DEFAULT_CONFIG.newLimit), 0, 100)),
  };
}

/**
 * FSRS-6 + 显式学习步骤。
 *
 * 选择 FSRS-6 而不是 FSRS-7：语言生词需要“刚刚忘记 → 1 分钟后重试 → 10 分钟后
 * 再试”的短步骤；FSRS-6 对学习步骤的控制更直接，卡片状态也只有 stability /
 * difficulty 两个核心量，迁移与跨端同步更稳。FSRS-7 的默认首次间隔对生词偏长。
 */
export async function initSrs(raw?: Partial<SrsSettings> | null): Promise<void> {
  const config = normalizeConfig(raw);
  const seq = ++initSequence;
  const created = await DefaultScheduler({
    version: 'FSRS-6',
    desiredRetention: config.desiredRetention,
    maximumInterval: config.maximumInterval,
    enableFuzz: false,
    enableShortTerm: true,
    learningSteps: ['1m', '10m'],
    relearningSteps: ['10m'],
  });
  // 设置页连续拖动滑杆时，只让最后一次初始化生效。
  if (seq !== initSequence) return;
  scheduler = created;
  activeConfig = config;
}

export function getSrsSettings(): SrsSettings {
  return { ...activeConfig };
}

export function srsReady(): boolean {
  return scheduler !== null;
}

function getScheduler(): Scheduler {
  if (!scheduler) throw new Error('FSRS 调度器尚未初始化');
  return scheduler;
}

function stateStatus(state: number): FsrsCardState['scheduleStatus'] {
  if (state === State.Learning) return 'learning';
  if (state === State.Review) return 'review';
  if (state === State.Relearning) return 'relearning';
  return 'new';
}

/**
 * 旧 SM-2 卡片没有 stability/difficulty。第一次用 FSRS 复习时按旧间隔和
 * ease 反推一个近似的记忆状态，既不把用户已有的复习历史清零，也不假装
 * 它是一次全新的学习。
 */
function cardFromEntry(entry: VocabEntry, now: number): any {
  const s = getScheduler();
  const blank = s.newCard({ now: new Date(now) });
  if (entry.fsrs) {
    return {
      ...blank,
      stability: entry.fsrs.stability,
      difficulty: entry.fsrs.difficulty,
      state: entry.fsrs.state,
      scheduleStatus: entry.fsrs.scheduleStatus,
      dueAt: new Date(entry.due),
      lastReviewAt: entry.fsrs.lastReviewAt ? new Date(entry.fsrs.lastReviewAt) : null,
      cardId: entry.id,
      reps: entry.reps,
      lapses: entry.lapses,
      scheduledDays: entry.fsrs.scheduledDays,
      learningStep: entry.fsrs.learningStep,
    };
  }

  const oldInterval = Math.max(0, Number(entry.interval) || 0);
  const oldEase = Math.max(1.3, Math.min(3.2, Number(entry.ease) || 2.5));
  if (oldInterval > 0) {
    // ease 2.5 映射到难度 5；ease 越低，难度越高。
    const difficulty = clamp(11 - oldEase * 2.4, 1, 10);
    return {
      ...blank,
      stability: clamp(oldInterval, 0.1, 36500),
      difficulty,
      state: State.Review,
      scheduleStatus: 'review',
      dueAt: new Date(entry.due),
      lastReviewAt: new Date(Math.min(now, entry.due - oldInterval * DAY)),
      cardId: entry.id,
      reps: entry.reps,
      lapses: entry.lapses,
      scheduledDays: oldInterval,
      learningStep: 0,
    };
  }

  if (entry.reps > 0) {
    return {
      ...blank,
      stability: 0.2,
      difficulty: 5,
      state: State.Learning,
      scheduleStatus: 'learning',
      dueAt: new Date(entry.due),
      lastReviewAt: new Date(Math.min(now, entry.due - 10 * MIN)),
      cardId: entry.id,
      reps: entry.reps,
      lapses: entry.lapses,
      scheduledDays: 0,
      learningStep: 0,
    };
  }

  return { ...blank, cardId: entry.id };
}

function toEntry(entry: VocabEntry, card: any, now: number): VocabEntry {
  const state = Number(card.state);
  const fsrs: FsrsCardState = {
    stability: Number(Number(card.stability).toFixed(4)),
    difficulty: Number(Number(card.difficulty).toFixed(4)),
    state,
    scheduleStatus: card.scheduleStatus ?? stateStatus(state),
    lastReviewAt: card.lastReviewAt instanceof Date ? card.lastReviewAt.getTime() : null,
    scheduledDays: Number(Number(card.scheduledDays).toFixed(6)),
    learningStep: Math.max(0, Math.round(Number(card.learningStep) || 0)),
    version: FSRS_VERSION,
  };
  return {
    ...entry,
    due: card.dueAt instanceof Date ? card.dueAt.getTime() : Number(card.dueAt),
    interval: fsrs.scheduledDays,
    reps: Math.max(0, Math.round(Number(card.reps) || 0)),
    lapses: Math.max(0, Math.round(Number(card.lapses) || 0)),
    fsrs,
    updatedAt: now,
  };
}

export interface GradeResult {
  entry: VocabEntry;
  log: ReviewLog;
}

/** 计算某一档评级后的卡片与日志，不写库。 */
export function gradeCardDetailed(entry: VocabEntry, grade: Grade, now = Date.now()): GradeResult {
  const s = getScheduler();
  const card = cardFromEntry(entry, now);
  const result = s.review({ card, grade: RATING[grade], now: new Date(now) });
  const next = toEntry(entry, result.card, now);
  const lastReviewAt = entry.fsrs?.lastReviewAt ?? (card.lastReviewAt instanceof Date ? card.lastReviewAt.getTime() : null);
  const log: ReviewLog = {
    id: uid('r_'),
    vocabId: entry.id,
    lemma: entry.lemma,
    rating: grade,
    state: Number(result.revlog.state),
    scheduledDays: Number(Number(result.card.scheduledDays).toFixed(6)),
    elapsedDays: Number((lastReviewAt ? Math.max(0, now - lastReviewAt) / DAY : 0).toFixed(4)),
    stability: Number(Number(result.card.stability).toFixed(4)),
    difficulty: Number(Number(result.card.difficulty).toFixed(4)),
    due: next.due,
    reviewedAt: now,
  };
  return { entry: next, log };
}

/** 兼容旧调用点：只返回更新后的卡片。 */
export function gradeCard(entry: VocabEntry, grade: Grade, now = Date.now()): VocabEntry {
  return gradeCardDetailed(entry, grade, now).entry;
}

/** 四档评级分别会把卡片推到什么时候，用于按钮上的间隔预览。 */
export function previewIntervals(entry: VocabEntry, now = Date.now()): Record<Grade, number> {
  const s = getScheduler();
  const card = cardFromEntry(entry, now);
  const preview = s.preview({ card, now: new Date(now) });
  const out = {} as Record<Grade, number>;
  for (const item of preview) {
    const grade = (Object.keys(RATING) as Grade[]).find((g) => RATING[g] === item.grade);
    if (grade) out[grade] = item.card.dueAt.getTime();
  }
  return out;
}

export function describeInterval(entry: VocabEntry, grade: Grade): string {
  try {
    const due = previewIntervals(entry)[grade];
    return formatDuration(due - Date.now());
  } catch {
    return '—';
  }
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= MIN / 2) return '现在';
  if (ms < 60 * MIN) return `${Math.max(1, Math.round(ms / MIN))} 分钟`;
  if (ms < DAY) return `${Math.max(1, Math.round(ms / (60 * MIN)))} 小时`;
  const days = Math.max(1, Math.round(ms / DAY));
  if (days < 30) return `${days} 天`;
  if (days < 365) return `${(days / 30).toFixed(1)} 个月`;
  return `${(days / 365).toFixed(1)} 年`;
}

export function nextDueLabel(entry: VocabEntry, now = Date.now()): string {
  const diff = entry.due - now;
  if (diff <= 0) return '待复习';
  if (diff < 60 * MIN) return `${Math.max(1, Math.round(diff / MIN))} 分钟后`;
  if (diff < DAY) return `${Math.max(1, Math.round(diff / (60 * MIN)))} 小时后`;
  const days = Math.round(diff / DAY);
  return `${days} 天后`;
}

export function fsrsStateLabel(entry: VocabEntry): string {
  if (entry.fsrs) return STATE_LABEL[entry.fsrs.state] ?? '复习中';
  if (entry.interval > 0 || entry.reps > 0) return '待迁移';
  return '新词';
}

export function isNewCard(entry: VocabEntry): boolean {
  if (entry.fsrs) return entry.fsrs.state === State.New;
  return entry.reps === 0 && entry.interval <= 0;
}

export function isMastered(entry: VocabEntry): boolean {
  return entry.interval >= 21;
}

/** 当前记忆可提取概率（0–1）；没有 FSRS 历史的旧卡片返回 null。 */
export function retrievability(entry: VocabEntry, now = Date.now()): number | null {
  if (!entry.fsrs || !entry.fsrs.lastReviewAt) return null;
  try {
    const elapsed = Math.max(0, now - entry.fsrs.lastReviewAt) / DAY;
    return clamp(getScheduler().model.forgettingCurve({ stability: entry.fsrs.stability, difficulty: entry.fsrs.difficulty }, elapsed), 0, 1);
  } catch {
    return null;
  }
}
