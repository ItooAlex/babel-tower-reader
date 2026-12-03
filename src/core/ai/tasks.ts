import type { AIConfig } from '@/core/types';
import { complete, parseJSONLoose } from './client';
import {
  TEACHER_SYSTEM,
  TRANSLATOR_SYSTEM,
  analyzeSentencePrompt,
  chapterSummaryPrompt,
  defineWordPrompt,
  grammarDeepDivePrompt,
  simplifyPrompt,
  translateBatchPrompt,
  translateParagraphsPrompt,
} from './prompts';

export interface GrammarPoint {
  title: string;
  detail: string;
}
export interface VocabHint {
  word: string;
  lemma: string;
  pos?: string;
  zh: string;
  note?: string;
}
export interface SentenceAnalysis {
  translation: string;
  literal?: string;
  grammar?: { structure?: string; points?: GrammarPoint[] };
  vocab?: VocabHint[];
  nuance?: string;
}
export interface WordCard {
  lemma: string;
  phonetic?: string;
  pos?: string;
  zh: string;
  en?: string;
  example?: string;
  exampleZh?: string;
  collocations?: string[];
  level?: string;
  etymology?: string;
}
export interface DeepGrammar {
  segments: { part: string; text: string; note?: string }[];
  tree: string;
  traps: string[];
}

export async function translateBatch(
  cfg: AIConfig,
  sentences: string[],
  opts: { context?: string; signal?: AbortSignal; onDelta?: (t: string) => void } = {},
): Promise<string[]> {
  if (!sentences.length) return [];
  const raw = await complete(cfg, {
    system: TRANSLATOR_SYSTEM,
    messages: [{ role: 'user', content: translateBatchPrompt(sentences, opts.context) }],
    signal: opts.signal,
    onDelta: opts.onDelta,
    cacheTag: 'translate-batch',
    maxTokens: Math.min(4000, 400 + sentences.length * 120),
  });
  try {
    const data = parseJSONLoose<{ items: { i: number; zh: string }[] }>(raw);
    const out = new Array(sentences.length).fill('');
    for (const it of data.items ?? []) {
      const idx = Number(it.i) - 1;
      if (idx >= 0 && idx < out.length) out[idx] = (it.zh ?? '').trim();
    }
    return out;
  } catch {
    // 退化：按行切分
    const lines = raw.split('\n').map((l) => l.replace(/^\s*\[?\d+\]?[.、)]\s*/, '').trim()).filter(Boolean);
    return sentences.map((_, i) => lines[i] ?? '');
  }
}

export async function analyzeSentence(
  cfg: AIConfig,
  sentence: string,
  opts: { context?: string; signal?: AbortSignal } = {},
): Promise<SentenceAnalysis> {
  const raw = await complete(cfg, {
    system: TEACHER_SYSTEM,
    messages: [{ role: 'user', content: analyzeSentencePrompt(sentence, opts.context) }],
    signal: opts.signal,
    cacheTag: 'analyze',
    maxTokens: 1600,
  });
  const data = parseJSONLoose<SentenceAnalysis>(raw);
  if (!data.translation) data.translation = '';
  return data;
}

export async function defineWord(
  cfg: AIConfig,
  word: string,
  opts: { sentence?: string; book?: string; signal?: AbortSignal } = {},
): Promise<WordCard> {
  const raw = await complete(cfg, {
    system: TEACHER_SYSTEM,
    messages: [{ role: 'user', content: defineWordPrompt(word, opts.sentence, opts.book) }],
    signal: opts.signal,
    cacheTag: 'define',
    maxTokens: 900,
  });
  const data = parseJSONLoose<WordCard>(raw);
  if (!data.zh) throw new Error('模型没有返回释义');
  return data;
}

export async function translateParagraphs(
  cfg: AIConfig,
  paragraphs: string[],
  opts: { signal?: AbortSignal } = {},
): Promise<string[]> {
  if (!paragraphs.length) return [];
  const raw = await complete(cfg, {
    system: TRANSLATOR_SYSTEM,
    messages: [{ role: 'user', content: translateParagraphsPrompt(paragraphs) }],
    signal: opts.signal,
    cacheTag: 'translate-para',
    maxTokens: Math.min(6000, 500 + paragraphs.join(' ').length * 1.4),
  });
  const data = parseJSONLoose<{ items: { i: number; zh: string }[] }>(raw);
  const out = new Array(paragraphs.length).fill('');
  for (const it of data.items ?? []) {
    const idx = Number(it.i) - 1;
    if (idx >= 0 && idx < out.length) out[idx] = (it.zh ?? '').trim();
  }
  return out;
}

export async function summarizeChapter(
  cfg: AIConfig,
  title: string,
  text: string,
  signal?: AbortSignal,
): Promise<{ summary: string; expressions: { en: string; zh: string }[] }> {
  const raw = await complete(cfg, {
    system: TEACHER_SYSTEM,
    messages: [{ role: 'user', content: chapterSummaryPrompt(title, text) }],
    signal,
    cacheTag: 'summary',
    maxTokens: 900,
  });
  return parseJSONLoose(raw);
}

export async function deepGrammar(cfg: AIConfig, sentence: string, signal?: AbortSignal): Promise<DeepGrammar> {
  const raw = await complete(cfg, {
    system: TEACHER_SYSTEM,
    messages: [{ role: 'user', content: grammarDeepDivePrompt(sentence) }],
    signal,
    cacheTag: 'grammar',
    maxTokens: 1200,
  });
  return parseJSONLoose(raw);
}

export async function simplifySentence(cfg: AIConfig, sentence: string, signal?: AbortSignal): Promise<{ simple: string; why: string }> {
  const raw = await complete(cfg, {
    system: TEACHER_SYSTEM,
    messages: [{ role: 'user', content: simplifyPrompt(sentence) }],
    signal,
    cacheTag: 'simplify',
    maxTokens: 500,
  });
  return parseJSONLoose(raw);
}
