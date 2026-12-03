import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/core/store';
import { saveReview } from '@/core/storage';
import { describeInterval, fsrsStateLabel, gradeCardDetailed, isNewCard, type Grade } from '@/core/srs';
import { Button, EmptyState } from '@/ui/components/ui';
import { Icon } from '@/ui/components/Icon';
import { cn } from '@/core/util';
import { speak } from '@/ui/reader/AssetImage';

export default function ReviewView() {
  const vocab = useApp((s) => s.vocab);
  const settings = useApp((s) => s.settings);
  const refresh = useApp((s) => s.refreshVocab);
  const setView = useApp((s) => s.setView);
  const [queue, setQueue] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [done, setDone] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const gradingRef = useRef(false);
  const toast = useApp((s) => s.toast);

  // 到期判断是一个随时间变化的函数，不是 vocab 的纯函数。必须让时间成为 state，
  // 否则 1m/10m 学习步骤和页面停留期间的到期卡永远不会被重新采样。
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const due = useMemo(() => vocab.filter((v) => !v.suspended && v.due <= now).sort((a, b) => a.due - b.due), [vocab, now]);
  const current = queue && queue[index] ? vocab.find((v) => v.id === queue[index]) : null;

  useEffect(() => {
    if (queue !== null || !due.length) return;
    // 到期复习优先，新词单独限量，避免一次导入几百个词后刷不完。
    const review = due.filter((v) => !isNewCard(v)).slice(0, settings.srs.reviewLimit);
    const fresh = due.filter((v) => isNewCard(v)).slice(0, settings.srs.newLimit);
    setQueue([...review, ...fresh].map((v) => v.id));
  }, [due, queue, settings.srs.reviewLimit, settings.srs.newLimit]);

  const grade = useCallback(
    async (g: Grade) => {
      // 评分不是幂等操作：双击/长按键盘会让同一张卡写两条日志并跳过下一张。
      if (!current || gradingRef.current) return;
      gradingRef.current = true;
      try {
        const result = gradeCardDetailed(current, g);
        await saveReview(result.entry, result.log);
        await refresh();
        setRevealed(false);
        setDone((d) => d + 1);
        setIndex((i) => i + 1);
      } catch (e) {
        toast(e instanceof Error ? e.message : '保存复习结果失败', 'error');
      } finally {
        gradingRef.current = false;
      }
    },
    [current, refresh, toast],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!current) return;
      if (e.key === ' ' && !revealed) {
        e.preventDefault();
        setRevealed(true);
      }
      if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        void grade((['again', 'hard', 'good', 'easy'] as Grade[])[Number(e.key) - 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, revealed, grade]);

  if (!due.length && queue === null) {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <h1>复习</h1>
            <p className="sub">FSRS 按记忆稳定度安排下次复习</p>
          </div>
        </header>
        <EmptyState
          icon="target"
          title="今天没有需要复习的词"
          desc="继续阅读，遇到生词时双击查词并加入生词本；新词会在下一轮按 FSRS 开始学习"
          action={<Button variant="primary" onClick={() => setView('library')}>去阅读</Button>}
        />
      </div>
    );
  }

  if (!current) {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <h1>复习</h1>
            <p className="sub">本轮完成</p>
          </div>
        </header>
        <div className="review-done">
          <div className="review-done-icon">
            <Icon name="check" size={30} />
          </div>
          <h2>完成 {done} 张卡片</h2>
          <p>FSRS 已根据你的评级重新安排到期时间；到点后再来。</p>
          <div className="review-done-actions">
            <Button
              variant="primary"
              onClick={() => {
                setNow(Date.now());
                setQueue(null);
                setIndex(0);
                setDone(0);
              }}
            >
              再来一轮
            </Button>
            <Button onClick={() => setView('vocab')}>查看生词本</Button>
          </div>
        </div>
      </div>
    );
  }

  const progress = queue ? index / queue.length : 0;

  return (
    <div className="page review-page">
      <header className="page-head">
        <div>
          <h1>复习</h1>
          <p className="sub">
            FSRS · 目标记忆率 {Math.round(settings.srs.desiredRetention * 100)}% · {index + 1} / {queue?.length ?? 0}
          </p>
        </div>
        <Button variant="ghost" onClick={() => setView('vocab')}>
          退出
        </Button>
      </header>

      <div className="review-progress">
        <i style={{ width: `${progress * 100}%` }} />
      </div>

      <div className={cn('review-card', revealed && 'is-revealed')}>
        <div className="review-front">
          <div className="review-badges">
            <span className="review-badge">FSRS-6</span>
            <span>{fsrsStateLabel(current)}</span>
            {current.fsrs && <span>稳定度 {stabilityLabel(current.fsrs.stability)}</span>}
          </div>
          <div className="review-word">
            {current.lemma}
            <button className="icon-btn" onClick={() => speak(current.lemma)} title="朗读">
              <Icon name="volume" size={17} />
            </button>
          </div>
          {current.ipa && <div className="review-ipa">{current.ipa}</div>}
          {current.sentence && <p className="review-sentence">{blank(current.sentence, current.lemma)}</p>}
        </div>

        {revealed ? (
          <div className="review-back">
            <div className="review-def">
              {current.pos && <em>{current.pos}</em>}
              {current.zh}
            </div>
            {current.en && <p className="review-en">{current.en}</p>}
            {current.sentence && <p className="review-ctx">{current.sentence}</p>}
            {current.sentenceZh && <p className="review-ctx zh">{current.sentenceZh}</p>}
            {current.bookTitle && <p className="review-src">《{current.bookTitle}》</p>}
          </div>
        ) : (
          <button className="reveal-btn" onClick={() => setRevealed(true)}>
            显示答案 <kbd>Space</kbd>
          </button>
        )}
      </div>

      {revealed && (
        <div className="grade-row">
          {(['again', 'hard', 'good', 'easy'] as Grade[]).map((g, i) => (
            <button key={g} className={cn('grade', `grade-${g}`)} onClick={() => grade(g)}>
              <span>{g === 'again' ? '忘记' : g === 'hard' ? '模糊' : g === 'good' ? '记得' : '简单'}</span>
              <em>{describeInterval(current, g)}</em>
              <kbd>{i + 1}</kbd>
            </button>
          ))}
        </div>
      )}

      {!revealed && <div className="review-hint">先回想一下这个词的意思，再显示答案</div>}
    </div>
  );
}

function blank(sentence: string, word: string) {
  const re = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]{0,3})\\b`, 'i');
  const m = sentence.match(re);
  if (!m) return sentence;
  const i = m.index ?? 0;
  return (
    <>
      {sentence.slice(0, i)}
      <span className="blank">____</span>
      {sentence.slice(i + m[0].length)}
    </>
  );
}

function stabilityLabel(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return '—';
  if (days < 1) return `${Math.max(1, Math.round(days * 24))} 小时`;
  if (days < 30) return `${days.toFixed(1)} 天`;
  if (days < 365) return `${(days / 30).toFixed(1)} 个月`;
  return `${(days / 365).toFixed(1)} 年`;
}
