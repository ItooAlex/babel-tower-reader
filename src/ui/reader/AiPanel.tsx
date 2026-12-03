import React, { useEffect, useRef, useState } from 'react';
import type { BookMeta } from '@/core/types';
import { useApp } from '@/core/store';
import { analyzeSentence, defineWord, type SentenceAnalysis, type WordCard as WordCardData } from '@/core/ai/tasks';
import { Icon } from '@/ui/components/Icon';
import { Button, Spinner } from '@/ui/components/ui';
import { cn } from '@/core/util';
import { newVocab, saveVocab, findVocab } from '@/core/storage';
import { speak } from './AssetImage';

interface Props {
  book: BookMeta;
  sentence: string;
  context?: string;
  onClose: () => void;
  onAddHighlight: (translation?: string) => void;
  onWordClick: (word: string) => void;
}

type Tab = 'translation' | 'grammar' | 'vocab';

export function AiPanel({ book, sentence, context, onClose, onAddHighlight, onWordClick }: Props) {
  const settings = useApp((s) => s.settings);
  const toast = useApp((s) => s.toast);
  const [data, setData] = useState<SentenceAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('translation');
  const abortRef = useRef<AbortController | null>(null);

  const hasApiKey = useApp((s) => s.hasApiKey);
  const hasKey = hasApiKey || settings.ai.provider === 'ollama';

  useEffect(() => {
    setData(null);
    setError('');
    setTab('translation');
    if (!hasKey) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    analyzeSentence(settings.ai, sentence, { context, signal: controller.signal })
      .then((res) => setData(res))
      .catch((e) => {
        if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentence, settings.ai.provider, settings.ai.baseUrl, settings.ai.model, hasApiKey]);

  const addWord = async (hint: { word: string; lemma: string; pos?: string; zh: string; note?: string }) => {
    const lemma = (hint.lemma || hint.word).toLowerCase();
    const exists = await findVocab(lemma);
    if (exists) {
      toast(`「${lemma}」已在生词本中`);
      return;
    }
    await saveVocab(
      newVocab({
        lemma,
        surface: hint.word,
        zh: hint.zh,
        pos: hint.pos,
        bookId: book.id,
        bookTitle: book.title,
        sentence,
        tags: [],
      }),
    );
    await useApp.getState().refreshVocab();
    toast(`已加入生词本：${lemma}`, 'success');
  };

  return (
    <aside className="ai-panel">
      <header className="ai-head">
        <div className="ai-title">
          <Icon name="sparkles" size={16} />
          <span>AI 精读</span>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="关闭">
          <Icon name="close" size={18} />
        </button>
      </header>

      <div className="ai-sentence">
        <p>{sentence}</p>
        <div className="ai-sentence-actions">
          <button onClick={() => speak(sentence)} title="朗读">
            <Icon name="volume" size={15} /> 朗读
          </button>
          <button onClick={() => navigator.clipboard?.writeText(sentence)} title="复制">
            <Icon name="copy" size={15} /> 复制
          </button>
          <button onClick={() => onAddHighlight(data?.translation)} title="加入摘录">
            <Icon name="bookmark" size={15} /> 摘录
          </button>
        </div>
      </div>

      {!hasKey ? (
        <div className="ai-empty">
          <Icon name="sparkles" size={22} />
          <h4>还没有配置 AI 服务</h4>
          <p>填入你自己的 API Key 后，这里会出现翻译、语法与词汇解析。密钥只保存在本机。</p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              onClose();
              useApp.getState().setView('settings');
            }}
          >
            去配置
          </Button>
        </div>
      ) : (
        <>
          <div className="ai-tabs">
            <button className={cn(tab === 'translation' && 'is-active')} onClick={() => setTab('translation')}>
              翻译
            </button>
            <button className={cn(tab === 'grammar' && 'is-active')} onClick={() => setTab('grammar')}>
              语法
            </button>
            <button className={cn(tab === 'vocab' && 'is-active')} onClick={() => setTab('vocab')}>
              词汇 {data?.vocab?.length ? `· ${data.vocab.length}` : ''}
            </button>
          </div>

          <div className="ai-body">
            {loading && !data && (
              <div className="ai-loading">
                <Spinner size={18} />
                <span>正在解析这句话…</span>
              </div>
            )}
            {error && <div className="ai-error">{error}</div>}

            {data && tab === 'translation' && (
              <div className="ai-translation">
                <div className="ai-zh">{data.translation || '（无译文）'}</div>
                {data.literal && (
                  <div className="ai-literal">
                    <span>直译</span>
                    {data.literal}
                  </div>
                )}
                {data.nuance && (
                  <div className="ai-nuance">
                    <Icon name="info" size={14} />
                    {data.nuance}
                  </div>
                )}
              </div>
            )}

            {data && tab === 'grammar' && (
              <div className="ai-grammar">
                {data.grammar?.structure && (
                  <div className="grammar-structure">
                    <span>句子骨架</span>
                    <strong>{data.grammar.structure}</strong>
                  </div>
                )}
                {(data.grammar?.points ?? []).map((p, i) => (
                  <div className="grammar-point" key={i}>
                    <h5>{p.title}</h5>
                    <p>{p.detail}</p>
                  </div>
                ))}
                {!data.grammar?.points?.length && <p className="muted">这句话结构较直接，没有特别的语法点。</p>}
              </div>
            )}

            {data && tab === 'vocab' && (
              <div className="ai-vocab">
                {(data.vocab ?? []).map((v, i) => (
                  <div className="vocab-row" key={i}>
                    <button className="vocab-word" onClick={() => onWordClick(v.lemma || v.word)}>
                      <strong>{v.word}</strong>
                      {v.pos && <em>{v.pos}</em>}
                    </button>
                    <span className="vocab-zh">{v.zh}</span>
                    {v.note && <span className="vocab-note">{v.note}</span>}
                    <button className="vocab-add" onClick={() => addWord(v)} title="加入生词本">
                      <Icon name="plus" size={15} />
                    </button>
                  </div>
                ))}
                {!data.vocab?.length && <p className="muted">没有需要特别记忆的词。</p>}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}

/* ---------------------------------------------------------------- 单词卡 */

export function WordCard({
  word,
  book,
  sentence,
  x,
  y,
  onClose,
}: {
  word: string;
  book: BookMeta;
  sentence?: string;
  x: number;
  y: number;
  onClose: () => void;
}) {
  const settings = useApp((s) => s.settings);
  const toast = useApp((s) => s.toast);
  const [data, setData] = useState<WordCardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    defineWord(settings.ai, word, { sentence, book: book.title, signal: controller.signal })
      .then((d) => alive && setData(d))
      .catch((e) => {
        if (alive && !(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word]);

  const left = Math.min(Math.max(16, x - 170), window.innerWidth - 356);
  const top = Math.min(Math.max(16, y + 14), window.innerHeight - 300);

  const add = async () => {
    if (!data) return;
    const exists = await findVocab(data.lemma.toLowerCase());
    if (exists) {
      toast(`「${data.lemma}」已在生词本中`);
      onClose();
      return;
    }
    await saveVocab(
      newVocab({
        lemma: data.lemma.toLowerCase(),
        surface: word,
        zh: data.zh,
        en: data.en,
        ipa: data.phonetic,
        pos: data.pos,
        example: data.example,
        exampleZh: data.exampleZh,
        collocations: data.collocations,
        level: data.level,
        bookId: book.id,
        bookTitle: book.title,
        sentence,
        tags: [],
      }),
    );
    await useApp.getState().refreshVocab();
    toast(`已加入生词本：${data.lemma}`, 'success');
    onClose();
  };

  return (
    <>
      <div className="word-backdrop" onMouseDown={onClose} />
      <div className="word-card" style={{ left, top }}>
        <div className="word-head">
          <div>
            <h4>{data?.lemma || word}</h4>
            {data?.phonetic && <span className="phonetic">{data.phonetic}</span>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="close" size={16} />
          </button>
        </div>

        {loading && (
          <div className="word-loading">
            <Spinner size={15} /> 查词中…
          </div>
        )}
        {error && <div className="ai-error">{error}</div>}
        {data && (
          <>
            <div className="word-def">
              {data.pos && <em>{data.pos}</em>}
              <span>{data.zh}</span>
            </div>
            {data.en && <p className="word-en">{data.en}</p>}
            {data.example && (
              <div className="word-example">
                <p>{data.example}</p>
                {data.exampleZh && <p className="zh">{data.exampleZh}</p>}
              </div>
            )}
            {!!data.collocations?.length && (
              <div className="word-collo">
                {data.collocations.slice(0, 4).map((c, i) => (
                  <span key={i}>{c}</span>
                ))}
              </div>
            )}
            <div className="word-actions">
              <Button variant="primary" size="sm" icon="plus" onClick={add}>
                加入生词本
              </Button>
              <button className="icon-btn" onClick={() => speak(data.lemma)} title="朗读">
                <Icon name="volume" size={17} />
              </button>
              {data.level && <span className="word-level">{data.level}</span>}
            </div>
          </>
        )}
      </div>
    </>
  );
}
