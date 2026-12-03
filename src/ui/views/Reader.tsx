import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BookMeta, ChapterBundle, ReadingProgress } from '@/core/types';
import { isLegacyPdfBook } from '@/core/types';
import { useApp } from '@/core/store';
import { getBook, getBundle, getProgress, saveProgress, saveHighlight, touchBook, listHighlights } from '@/core/storage';
import { sentenceSpans } from '@/core/text/segment';
import { translateBatch } from '@/core/ai/tasks';
import { getTranslations, putTranslations } from '@/core/ai/translationCache';
import { Reflow, type ReflowHandle } from '@/ui/reader/Reflow';
import { AiPanel, WordCard } from '@/ui/reader/AiPanel';
import { Icon } from '@/ui/components/Icon';
import { Button, IconButton, Popover, Segmented, Slider, Spinner, Switch } from '@/ui/components/ui';
import { cn, uid } from '@/core/util';
import type { Highlight } from '@/core/types';

type AiTarget = { bi: number; si: number; text: string; context?: string };

export default function Reader() {
  const bookId = useApp((s) => s.bookId)!;
  const closeBook = useApp((s) => s.closeBook);
  const settings = useApp((s) => s.settings);
  const updateReader = useApp((s) => s.updateReader);
  const toast = useApp((s) => s.toast);

  const [book, setBook] = useState<BookMeta | null>(null);
  const [bundle, setBundle] = useState<ChapterBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatal, setFatal] = useState('');

  const [chapterIndex, setChapterIndex] = useState(0);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [initialBlock, setInitialBlock] = useState(0);
  const [pageHint, setPageHint] = useState<'first' | 'last' | null>('first');

  const [chrome, setChrome] = useState(true);
  const [tocOpen, setTocOpen] = useState(false);
  const [typoOpen, setTypoOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [aiTarget, setAiTarget] = useState<AiTarget | null>(null);
  const [wordTarget, setWordTarget] = useState<{ word: string; x: number; y: number } | null>(null);
  const [translations, setTranslations] = useState<Map<string, string>>(new Map());
  const [highlightSet, setHighlightSet] = useState<Set<string>>(new Set());
  const [pretranslating, setPretranslating] = useState<{ done: number; total: number } | null>(null);

  const reflowRef = useRef<ReflowHandle | null>(null);
  const visibleBlocks = useRef<number[]>([]);
  const inflight = useRef<Set<string>>(new Set());
  const anchorBlock = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lang = settings.reader.targetLang;
  const mode = settings.reader.bilingual;
  const hasApiKey = useApp((s) => s.hasApiKey);
  const hasKey = hasApiKey || settings.ai.provider === 'ollama';

  /* ------------------------------------------------------------- 载入数据 */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [b, bn, p] = await Promise.all([getBook(bookId), getBundle(bookId), getProgress(bookId)]);
        if (!alive) return;
        if (!b) throw new Error('书籍不存在');
        if (isLegacyPdfBook(b)) throw new Error('PDF 格式已不再支持；请从书架移除这本书，或转换为 EPUB/TXT 后再导入。');
        setBook(b);
        const jump = useApp.getState().jump;
        if (bn && bn.chapters.length) {
          setBundle(bn);
          if (jump && jump.bookId === bookId) {
            setChapterIndex(Math.min(jump.chapterIndex, bn.chapters.length - 1));
            setInitialBlock(jump.blockIndex);
            setPageHint(null);
            useApp.getState().clearJump();
          } else if (p) {
            setChapterIndex(Math.min(p.chapterIndex, bn.chapters.length - 1));
            setInitialBlock(p.blockIndex);
            setPageHint(null);
          }
        }
        await touchBook(bookId);
        const hls = await listHighlights(bookId);
        const set = new Set<string>();
        for (const h of hls) set.add(`${h.chapterIndex}:${h.blockIndex}:${h.sentIndex ?? 0}`);
        if (alive) setHighlightSet(set);
      } catch (e) {
        if (alive) setFatal(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [bookId]);

  /* ------------------------------------------------------------ 进度持久化 */
  const persistProgress = useCallback(
    (ci: number, bi: number, pct: number) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        const rec: ReadingProgress = {
          bookId,
          chapterIndex: ci,
          blockIndex: bi,
          percent: Math.max(0, Math.min(1, pct)),
          updatedAt: Date.now(),
        };
        void saveProgress(rec);
        useApp.setState((s) => ({ progress: { ...s.progress, [bookId]: rec } }));
      }, 600);
    },
    [bookId],
  );

  useEffect(() => {
    if (!bundle) return;
    const total = bundle.chapters.length || 1;
    const pct = bundle.chapters.length ? (chapterIndex + page / Math.max(1, pages)) / total : 0;
    persistProgress(chapterIndex, anchorBlock.current, pct);
  }, [chapterIndex, page, pages, bundle, persistProgress]);

  /* ------------------------------------------------------------ 译文预取 */
  const applyTranslations = useCallback((entries: [string, string][]) => {
    if (!entries.length) return;
    setTranslations((prev) => {
      const next = new Map(prev);
      for (const [k, v] of entries) next.set(k, v);
      return next;
    });
  }, []);

  const ensureTranslations = useCallback(
    async (blockIndices: number[]) => {
      if (!bundle) return;
      if (mode === 'off' || mode === 'popup') return;
      if (!hasKey || !settings.reader.autoTranslate) return;
      if (!blockIndices.length) return;
      const chapter = bundle.chapters[chapterIndex];
      if (!chapter) return;

      const wanted: { key: string; text: string }[] = [];
      for (const bi of blockIndices.slice(0, 24)) {
        const block = chapter.blocks[bi];
        if (!block || !('text' in block) || !block.text.trim() || block.t === 'pre') continue;
        if (mode === 'paragraph') {
          const key = `p:${chapterIndex}:${bi}`;
          if (!translations.has(key) && !inflight.current.has(key)) wanted.push({ key, text: block.text });
        } else if (mode === 'sentence') {
          const spans = sentenceSpans(block.text);
          spans.forEach((s, si) => {
            const key = `s:${chapterIndex}:${bi}:${si}`;
            if (!translations.has(key) && !inflight.current.has(key)) wanted.push({ key, text: s.text.trim() });
          });
        }
      }
      if (!wanted.length) return;

      // 先查长期缓存
      const cached = await getTranslations(wanted.map((w) => w.text), lang);
      if (cached.size) {
        const hits = wanted.filter((w) => cached.has(w.text)).map((w) => [w.key, cached.get(w.text)!] as [string, string]);
        applyTranslations(hits);
      }
      const missing = wanted.filter((w) => !cached.has(w.text)).slice(0, 20);
      if (!missing.length) return;
      for (const m of missing) inflight.current.add(m.key);

      const chunkSize = mode === 'paragraph' ? 5 : 10;
      const chunks: { key: string; text: string }[][] = [];
      for (let i = 0; i < missing.length; i += chunkSize) chunks.push(missing.slice(i, i + chunkSize));

      const contextText = blockIndices.length
        ? chapter.blocks[Math.max(0, blockIndices[0] - 1)]?.t && 'text' in chapter.blocks[Math.max(0, blockIndices[0] - 1)]
          ? ((chapter.blocks[Math.max(0, blockIndices[0] - 1)] as any).text as string).slice(-180)
          : undefined
        : undefined;

      await Promise.all(
        chunks.map(async (chunk) => {
          try {
            const results = await translateBatch(
              settings.ai,
              chunk.map((c) => c.text),
              { context: contextText },
            );
            const entries = chunk.map((c, i) => [c.key, results[i] ?? ''] as [string, string]).filter(([, v]) => v);
            applyTranslations(entries);
            await putTranslations(chunk.map((c, i) => [c.text, results[i] ?? ''] as [string, string]), lang);
          } catch (e) {
            // 静默失败，避免打断阅读
            console.warn('translate failed', e);
          } finally {
            for (const c of chunk) inflight.current.delete(c.key);
          }
        }),
      );
    },
    [bundle, chapterIndex, mode, hasKey, settings.reader.autoTranslate, settings.ai, translations, lang, applyTranslations],
  );

  const onVisible = useCallback(
    (list: number[]) => {
      visibleBlocks.current = list;
      const first = list.find((i) => i >= 0);
      if (first !== undefined) anchorBlock.current = first;
      void ensureTranslations(list);
    },
    [ensureTranslations],
  );

  /* ------------------------------------------------------------- 章节切换 */
  const gotoChapter = useCallback(
    (idx: number, block = 0, hint: 'first' | 'last' | null = null) => {
      if (!bundle) return;
      const clamped = Math.max(0, Math.min(bundle.chapters.length - 1, idx));
      setInitialBlock(block);
      setPageHint(hint);
      setPage(0);
      anchorBlock.current = block;
      setChapterIndex(clamped);
      setTocOpen(false);
    },
    [bundle],
  );

  const onNeedChapter = useCallback(
    (dir: 1 | -1) => {
      if (!bundle) return;
      if (dir === 1 && chapterIndex < bundle.chapters.length - 1) gotoChapter(chapterIndex + 1, 0, 'first');
      if (dir === -1 && chapterIndex > 0) gotoChapter(chapterIndex - 1, 0, 'last');
    },
    [bundle, chapterIndex, gotoChapter],
  );

  /* --------------------------------------------------------------- 摘录 */
  const addHighlight = useCallback(
    async (target: AiTarget, translated?: string) => {
      if (!book || !bundle) return;
      const chapter = bundle.chapters[chapterIndex];
      const h: Highlight = {
        id: uid('h_'),
        bookId: book.id,
        bookTitle: book.title,
        chapterIndex,
        chapterTitle: chapter?.title ?? '',
        blockIndex: target.bi,
        sentIndex: target.si,
        sentence: target.text.trim(),
        translated,
        color: 'yellow',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await saveHighlight(h);
      setHighlightSet((prev) => new Set(prev).add(`${chapterIndex}:${target.bi}:${target.si}`));
      await useApp.getState().refreshHighlights();
      toast('已加入摘录', 'success');
    },
    [book, bundle, chapterIndex, toast],
  );

  /* ------------------------------------------------------------ 预翻译本章 */
  const pretranslateChapter = useCallback(async () => {
    if (!bundle || !book) return;
    if (!hasKey) {
      toast('请先在设置中配置 AI 服务', 'error');
      return;
    }
    const chapter = bundle.chapters[chapterIndex];
    const targets: { key: string; text: string }[] = [];
    chapter.blocks.forEach((b, bi) => {
      if (!('text' in b) || !b.text.trim() || b.t === 'pre') return;
      if (mode === 'sentence') {
        sentenceSpans(b.text).forEach((s, si) => targets.push({ key: `s:${chapterIndex}:${bi}:${si}`, text: s.text.trim() }));
      } else {
        targets.push({ key: `p:${chapterIndex}:${bi}`, text: b.text });
      }
    });
    const cached = await getTranslations(targets.map((t) => t.text), lang);
    const missing = targets.filter((t) => !cached.has(t.text));
    if (!missing.length) {
      applyTranslations(targets.map((t) => [t.key, cached.get(t.text)!]));
      toast('本章译文已全部缓存');
      return;
    }
    setPretranslating({ done: 0, total: missing.length });
    const chunkSize = mode === 'sentence' ? 10 : 5;
    let done = targets.length - missing.length;
    for (let i = 0; i < missing.length; i += chunkSize) {
      const chunk = missing.slice(i, i + chunkSize);
      try {
        const res = await translateBatch(settings.ai, chunk.map((c) => c.text));
        applyTranslations(chunk.map((c, k) => [c.key, res[k] ?? ''] as [string, string]).filter(([, v]) => v));
        await putTranslations(chunk.map((c, k) => [c.text, res[k] ?? ''] as [string, string]), lang);
      } catch (e) {
        toast(e instanceof Error ? e.message : '翻译失败', 'error');
        break;
      }
      done += chunk.length;
      setPretranslating({ done, total: missing.length });
    }
    setPretranslating(null);
    toast('本章预翻译完成', 'success');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle, book, chapterIndex, mode, hasKey, settings.ai, lang, applyTranslations, toast]);

  /* ---------------------------------------------------------------- 键盘 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        reflowRef.current?.nextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        reflowRef.current?.prevPage();
      } else if (e.key === 'Escape') {
        if (wordTarget) setWordTarget(null);
        else if (aiTarget) setAiTarget(null);
        else if (tocOpen) setTocOpen(false);
        else if (typoOpen) setTypoOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wordTarget, aiTarget, tocOpen, typoOpen]);

  const chapter = bundle?.chapters[chapterIndex];
  const pct = bundle && bundle.chapters.length ? (chapterIndex + page / Math.max(1, pages)) / bundle.chapters.length : 0;
  const chapterSample = (() => {
    const blocks = chapter?.blocks ?? [];
    for (const b of blocks) {
      if (b.t === 'p' && b.text.length > 60) return b.text.slice(0, 400);
    }
    return blocks.find((b) => b.t === 'p')?.text?.slice(0, 400) ?? '';
  })();

  if (loading) {
    return (
      <div className="reader-loading">
        <Spinner size={22} />
        <span>正在打开…</span>
      </div>
    );
  }

  if (fatal || !book) {
    return (
      <div className="reader-loading">
        <p>{fatal || '无法打开这本书'}</p>
        <Button onClick={closeBook}>返回书架</Button>
      </div>
    );
  }

  return (
    <div className={cn('reader', !chrome && 'chrome-hidden', settings.reader.bilingual !== 'off' && 'with-zh', !!aiTarget && 'with-ai')}>
      {/* 顶部工具栏 */}
      <header className="reader-top">
        <div className="rt-left">
          <IconButton name="left" label="返回书架" onClick={closeBook} />
          <div className="rt-title" onClick={() => setTocOpen(true)}>
            <strong>{book.title}</strong>
            <span>{chapter?.title ?? `${book.chapterCount} 章`}</span>
          </div>
        </div>
        <div className="rt-right">
          <IconButton name="list" label="目录" active={tocOpen} onClick={() => setTocOpen((v) => !v)} />
          <div className="pop-anchor">
            <IconButton name="type" label="排版" active={typoOpen} onClick={() => setTypoOpen((v) => !v)} />
            <Popover open={typoOpen} onClose={() => setTypoOpen(false)} className="typo-pop" anchor="right">
              <TypographyPanel />
            </Popover>
          </div>
          <IconButton
            name="translate"
            label="双语对照"
            active={mode !== 'off' && mode !== 'popup'}
            onClick={() => {
              const next = mode === 'off' ? 'paragraph' : mode === 'paragraph' ? 'sentence' : 'off';
              updateReader({ bilingual: next });
              if (next === 'off') setTranslations(new Map());
              toast(next === 'off' ? '已关闭双语对照' : next === 'paragraph' ? '双语：段落后附译文' : '双语：逐句对照');
            }}
          />
          <IconButton name="sparkles" label="AI 精读" active={!!aiTarget} onClick={() => setAiTarget({ bi: -1, si: 0, text: chapterSample })} />
          <div className="pop-anchor">
            <IconButton name="more" label="更多" onClick={() => setMoreOpen((v) => !v)} />
            <Popover open={moreOpen} onClose={() => setMoreOpen(false)} className="more-pop" anchor="right">
              <button
                onClick={() => {
                  setMoreOpen(false);
                  void pretranslateChapter();
                }}
              >
                <Icon name="languages" size={16} /> 预翻译本章
              </button>
              <button
                onClick={() => {
                  setMoreOpen(false);
                  if (chapter) toast(`${chapter.blocks.length} 个段落 · ${chapter.title}`);
                }}
              >
                <Icon name="info" size={16} /> 本章信息
              </button>
            </Popover>
          </div>
        </div>
      </header>

      {/* 正文 */}
      <div className="reader-body">
        {bundle && chapter ? (
          <Reflow
            book={book}
            chapter={chapter}
            chapterIndex={chapterIndex}
            chapters={bundle.chapters}
            settings={settings.reader}
            initialBlock={initialBlock}
            initialPageHint={pageHint}
            page={page}
            translations={translations}
            highlights={highlightSet}
            onPageChange={(p, total) => {
              setPage(p);
              setPages(total);
            }}
            onVisible={onVisible}
            onNeedChapter={onNeedChapter}
            onSentenceTap={(bi, si, text) => {
              const ctx = bi > 0 && 'text' in chapter.blocks[bi - 1] ? (chapter.blocks[bi - 1] as any).text.slice(-160) : undefined;
              setAiTarget({ bi, si, text, context: ctx });
            }}
            onWordTap={(word, x, y) => setWordTarget({ word, x, y })}
            onHighlightTap={(bi, si, text) => {
              const ctx = bi > 0 && 'text' in chapter.blocks[bi - 1] ? (chapter.blocks[bi - 1] as any).text.slice(-160) : undefined;
              setAiTarget({ bi, si, text, context: ctx });
            }}
            onToggleChrome={() => setChrome((v) => !v)}
            onNextChapter={() => onNeedChapter(1)}
            registerHandle={(h) => (reflowRef.current = h)}
          />
        ) : null}
      </div>

      {/* 底部进度 */}
      <footer className="reader-bottom">
        <span className="pg">{page + 1} / {pages}</span>
        <div className="chapter-bar">
          <i style={{ width: `${Math.min(100, pct * 100)}%` }} />
        </div>
        <span className="pg-pct">{Math.round(pct * 100)}%</span>
        {pretranslating && (
          <span className="pretrans">
            <Spinner size={12} /> 预翻译 {pretranslating.done}/{pretranslating.total}
          </span>
        )}
      </footer>

      {/* 目录 */}
      {tocOpen && (
        <>
          <div className="drawer-backdrop" onMouseDown={() => setTocOpen(false)} />
          <aside className="toc-drawer">
            <header>
              <div>
                <h3>目录</h3>
                <span>{bundle?.chapters.length ?? 0} 章</span>
              </div>
              <IconButton name="close" label="关闭" onClick={() => setTocOpen(false)} />
            </header>
            <div className="toc-list">
              {bundle?.toc.map((t) => (
                <button
                  key={`${t.chapterIndex}-${t.label}`}
                  className={cn('toc-item', t.chapterIndex === chapterIndex && 'is-active')}
                  style={{ paddingLeft: 18 + Math.min(t.level, 3) * 12 }}
                  onClick={() => gotoChapter(t.chapterIndex)}
                >
                  <span className="toc-num">{t.chapterIndex + 1}</span>
                  <span className="toc-label">{t.label}</span>
                </button>
              ))}
            </div>
          </aside>
        </>
      )}

      {/* AI 面板 */}
      {aiTarget && aiTarget.text && (
        <>
          <div className="drawer-backdrop ai-backdrop" onMouseDown={() => setAiTarget(null)} />
          <AiPanel
            book={book}
            sentence={aiTarget.text}
            context={aiTarget.context}
            onClose={() => setAiTarget(null)}
            onAddHighlight={(tr) => {
              if (aiTarget.bi >= 0) void addHighlight(aiTarget, tr);
              else toast('请先在正文中点选一句话');
            }}
            onWordClick={(w) => setWordTarget({ word: w, x: window.innerWidth / 2, y: window.innerHeight / 2 })}
          />
        </>
      )}

      {wordTarget && <WordCard word={wordTarget.word} book={book} x={wordTarget.x} y={wordTarget.y} onClose={() => setWordTarget(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------- 排版面板 */

function TypographyPanel() {
  const settings = useApp((s) => s.settings);
  const updateReader = useApp((s) => s.updateReader);
  const r = settings.reader;

  return (
    <div className="typo">
      <div className="typo-row">
        <span>字号</span>
        <Slider value={r.fontSize} min={15} max={28} step={1} onChange={(v) => updateReader({ fontSize: v })} suffix="px" />
      </div>
      <div className="typo-row">
        <span>行距</span>
        <Slider value={r.lineHeight} min={1.3} max={2.2} step={0.05} onChange={(v) => updateReader({ lineHeight: v })} />
      </div>
      <div className="typo-row">
        <span>段距</span>
        <Slider value={r.paragraphSpacing} min={0.2} max={1.8} step={0.1} onChange={(v) => updateReader({ paragraphSpacing: v })} />
      </div>
      <div className="typo-row">
        <span>版心</span>
        <Slider value={r.measure} min={480} max={900} step={20} onChange={(v) => updateReader({ measure: v })} suffix="px" />
      </div>

      <div className="typo-sep" />

      <div className="typo-line">
        <span>字体</span>
        <Segmented
          size="sm"
          value={r.fontFamily}
          onChange={(v) => updateReader({ fontFamily: v })}
          options={[
            { value: 'serif', label: '衬线' },
            { value: 'sans', label: '无衬线' },
            { value: 'mono', label: '等宽' },
          ]}
        />
      </div>

      <div className="typo-line">
        <span>主题</span>
        <Segmented
          size="sm"
          value={r.theme}
          onChange={(v) => updateReader({ theme: v })}
          options={[
            { value: 'light', label: '纸白' },
            { value: 'sepia', label: '米黄' },
            { value: 'dark', label: '夜读' },
          ]}
        />
      </div>

      <div className="typo-line">
        <span>双语</span>
        <Segmented
          size="sm"
          value={r.bilingual}
          onChange={(v) => updateReader({ bilingual: v })}
          options={[
            { value: 'off', label: '关' },
            { value: 'paragraph', label: '段译' },
            { value: 'sentence', label: '句译' },
            { value: 'popup', label: '点按' },
          ]}
        />
      </div>

      <label className="typo-switch">
        <span>自动翻译当前页</span>
        <Switch checked={r.autoTranslate} onChange={(v) => updateReader({ autoTranslate: v })} />
      </label>
      <label className="typo-switch">
        <span>两端对齐</span>
        <Switch checked={r.justify} onChange={(v) => updateReader({ justify: v })} />
      </label>
      <label className="typo-switch">
        <span>英文断词</span>
        <Switch checked={r.hyphenate} onChange={(v) => updateReader({ hyphenate: v })} />
      </label>
    </div>
  );
}
