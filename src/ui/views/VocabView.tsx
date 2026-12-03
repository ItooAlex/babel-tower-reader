import React, { useMemo, useState } from 'react';
import { useApp } from '@/core/store';
import { removeVocab, saveReview, saveVocab, newVocab } from '@/core/storage';
import { describeInterval, fsrsStateLabel, gradeCardDetailed, isMastered, isNewCard, nextDueLabel, retrievability } from '@/core/srs';
import { defineWord } from '@/core/ai/tasks';
import { Button, EmptyState, Field, Modal, Select, TextArea, TextInput } from '@/ui/components/ui';
import { AnkiExportModal } from '@/ui/anki/AnkiExportModal';
import { Icon } from '@/ui/components/Icon';
import { cn, formatDate } from '@/core/util';
import { speak } from '@/ui/reader/AssetImage';
import type { VocabEntry } from '@/core/types';

export default function VocabView() {
  const vocab = useApp((s) => s.vocab);
  const refresh = useApp((s) => s.refreshVocab);
  const toast = useApp((s) => s.toast);
  const setView = useApp((s) => s.setView);
  const settings = useApp((s) => s.settings);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'due' | 'new' | 'learning' | 'mastered'>('all');
  const [exportOpen, setExportOpen] = useState(false);
  const [detail, setDetail] = useState<VocabEntry | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const now = Date.now();
  const due = vocab.filter((v) => !v.suspended && v.due <= now);
  const mastered = vocab.filter(isMastered);
  const learning = vocab.filter((v) => !isNewCard(v) && !isMastered(v));
  const newCount = vocab.filter(isNewCard).length;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vocab.filter((v) => {
      if (q && !v.lemma.toLowerCase().includes(q) && !v.zh.includes(q)) return false;
      if (filter === 'due') return v.due <= now && !v.suspended;
      if (filter === 'new') return isNewCard(v);
      if (filter === 'learning') return !isNewCard(v) && !isMastered(v);
      if (filter === 'mastered') return isMastered(v);
      return true;
    });
  }, [vocab, query, filter, now]);

  return (
    <div className="page vocab-page">
      <header className="page-head">
        <div>
          <h1>生词本</h1>
          <p className="sub">
            FSRS-6 · 目标记忆率 {Math.round(settings.srs.desiredRetention * 100)}% · 新词 {newCount} · 学习中 {learning.length}
          </p>
        </div>
        <div className="head-actions">
          <Button icon="plus" onClick={() => setAddOpen(true)}>
            手动添加
          </Button>
          <Button variant="primary" icon="download" onClick={() => setExportOpen(true)} disabled={!vocab.length}>
            导出 Anki
          </Button>
        </div>
      </header>

      <div className="stat-row">
        <div className="stat">
          <span>生词总数</span>
          <strong>{vocab.length}</strong>
        </div>
        <div className="stat">
          <span>今日待复习</span>
          <strong className="accent">{due.length}</strong>
        </div>
        <div className="stat">
          <span>长期掌握</span>
          <strong>{mastered.length}</strong>
        </div>
        <button className="stat stat-cta" onClick={() => setView('review')}>
          <span>开始复习</span>
          <Icon name="right" size={18} />
        </button>
      </div>

      <div className="lib-toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <TextInput placeholder="搜索单词或释义" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="lib-tools">
          <Select value={filter} onChange={(e) => setFilter(e.target.value as any)} className="select-sm">
            <option value="all">全部</option>
            <option value="due">待复习</option>
            <option value="new">新词</option>
            <option value="learning">学习中</option>
            <option value="mastered">已掌握</option>
          </Select>
        </div>
      </div>

      {!list.length ? (
        <EmptyState
          icon="cards"
          title={vocab.length ? '没有符合条件的词' : '生词本还是空的'}
          desc={vocab.length ? '换个筛选条件试试' : '阅读时双击单词，或在 AI 面板的「词汇」里点 + 收藏'}
          action={!vocab.length ? <Button onClick={() => setView('library')}>去书架</Button> : undefined}
        />
      ) : (
        <div className="vocab-list">
          {list.map((v) => (
            <article className="vocab-item" key={v.id} onClick={() => setDetail(v)}>
              <div className="vi-main">
                <div className="vi-word">
                  <strong>{v.lemma}</strong>
                  {v.ipa && <span className="ipa">{v.ipa}</span>}
                  {v.level && <span className="lvl">{v.level}</span>}
                </div>
                <div className="vi-def">
                  {v.pos && <em>{v.pos}</em>}
                  {v.zh}
                </div>
                {v.sentence && (
                  <div className="vi-sentence">
                    {renderSentence(v.sentence, v.lemma)}
                    {v.sentenceZh && <span className="vi-zh">{v.sentenceZh}</span>}
                  </div>
                )}
              </div>
              <div className="vi-side">
                <span className={cn('due-chip', v.due <= now && 'is-due')}>{nextDueLabel(v)}</span>
                <span className="state-chip">{fsrsStateLabel(v)}</span>
                {v.bookTitle && <span className="vi-book">{v.bookTitle}</span>}
                <span className="vi-date">{formatDate(v.createdAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      <AnkiExportModal open={exportOpen} onClose={() => setExportOpen(false)} entries={vocab} />

      {detail && (
        <VocabDetail
          entry={detail}
          onClose={() => setDetail(null)}
          onSaved={async () => {
            await refresh();
            setDetail(null);
            toast('已保存', 'success');
          }}
          onDeleted={async () => {
            await removeVocab(detail.id);
            await refresh();
            setDetail(null);
            toast('已从生词本移除');
          }}
        />
      )}

      <AddWordModal open={addOpen} onClose={() => setAddOpen(false)} onAdded={async () => { await refresh(); setAddOpen(false); }} />
    </div>
  );
}

function renderSentence(sentence: string, word: string) {
  const re = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]{0,3})\\b`, 'i');
  const m = sentence.match(re);
  if (!m) return sentence;
  const i = m.index ?? 0;
  return (
    <>
      {sentence.slice(0, i)}
      <b>{m[0]}</b>
      {sentence.slice(i + m[0].length)}
    </>
  );
}

function VocabDetail({
  entry,
  onClose,
  onSaved,
  onDeleted,
}: {
  entry: VocabEntry;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const [zh, setZh] = useState(entry.zh);
  const [en, setEn] = useState(entry.en ?? '');
  const [ipa, setIpa] = useState(entry.ipa ?? '');
  const [note, setNote] = useState(entry.tags.join(' '));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    await saveVocab({
      ...entry,
      zh,
      en,
      ipa,
      tags: note.split(/\s+/).filter(Boolean),
      updatedAt: Date.now(),
    });
    setBusy(false);
    onSaved();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={entry.lemma}
      width={560}
      footer={
        <>
          <Button variant="danger" onClick={onDeleted} icon="trash">
            移除
          </Button>
          <span style={{ flex: 1 }} />
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            保存
          </Button>
        </>
      }
    >
      <div className="detail-form">
        <Field label="释义">
          <TextArea rows={2} value={zh} onChange={(e) => setZh(e.target.value)} />
        </Field>
        <Field label="英文释义">
          <TextArea rows={2} value={en} onChange={(e) => setEn(e.target.value)} />
        </Field>
        <Field label="音标">
          <TextInput value={ipa} onChange={(e) => setIpa(e.target.value)} />
        </Field>
        <Field label="标签">
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="用空格分隔，如 cet6 小说" />
        </Field>
        {entry.sentence && (
          <div className="detail-sentence">
            <span>原句</span>
            <p>{entry.sentence}</p>
            {entry.sentenceZh && <p className="zh">{entry.sentenceZh}</p>}
          </div>
        )}
        <div className="detail-meta">
          <span>复习 {entry.reps} 次</span>
          <span>遗忘 {entry.lapses} 次</span>
          <span>{nextDueLabel(entry)}</span>
          <button className="icon-btn" onClick={() => speak(entry.lemma)} title="朗读">
            <Icon name="volume" size={17} />
          </button>
        </div>
        <div className="fsrs-panel">
          <div>
            <span>算法</span>
            <strong>FSRS-6</strong>
          </div>
          <div>
            <span>状态</span>
            <strong>{fsrsStateLabel(entry)}</strong>
          </div>
          <div>
            <span>稳定度</span>
            <strong>{entry.fsrs ? stabilityText(entry.fsrs.stability) : '首次复习建立'}</strong>
          </div>
          <div>
            <span>难度</span>
            <strong>{entry.fsrs ? `${entry.fsrs.difficulty.toFixed(1)} / 10` : '—'}</strong>
          </div>
          <div>
            <span>可回忆</span>
            <strong>{retrievabilityText(entry)}</strong>
          </div>
        </div>
        <div className="srs-actions">
          {(['again', 'hard', 'good', 'easy'] as const).map((g) => (
            <button
              key={g}
              onClick={async () => {
                const result = gradeCardDetailed({ ...entry, zh, en, ipa }, g);
                await saveReview(result.entry, result.log);
                onSaved();
              }}
            >
              <span>{g === 'again' ? '忘记' : g === 'hard' ? '模糊' : g === 'good' ? '记得' : '简单'}</span>
              <em>{describeInterval(entry, g)}</em>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function stabilityText(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return '—';
  if (days < 1) return `${Math.max(1, Math.round(days * 24))} 小时`;
  if (days < 30) return `${days.toFixed(1)} 天`;
  if (days < 365) return `${(days / 30).toFixed(1)} 个月`;
  return `${(days / 365).toFixed(1)} 年`;
}

function retrievabilityText(entry: VocabEntry): string {
  const value = retrievability(entry);
  return value === null ? '—' : `${Math.round(value * 100)}%`;
}

function AddWordModal({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {  const settings = useApp((s) => s.settings);
  const toast = useApp((s) => s.toast);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const w = word.trim();
    if (!w) return;
    setBusy(true);
    try {
      const card = await defineWord(settings.ai, w);
      await saveVocab(newVocab({ lemma: card.lemma.toLowerCase(), surface: w, zh: card.zh, en: card.en, ipa: card.phonetic, pos: card.pos, example: card.example, exampleZh: card.exampleZh, collocations: card.collocations, level: card.level, tags: [] }));
      toast(`已添加 ${card.lemma}`, 'success');
      setWord('');
      onAdded();
    } catch (e) {
      toast(e instanceof Error ? e.message : '查询失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="添加生词"
      width={440}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={busy} onClick={add} disabled={!word.trim()}>
            用 AI 查词并添加
          </Button>
        </>
      }
    >
      <Field label="英文单词" hint="会调用 AI 生成释义、音标与例句">
        <TextInput autoFocus value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="serendipity" />
      </Field>
    </Modal>
  );
}
