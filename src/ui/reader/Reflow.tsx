import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Block, BookMeta, Chapter, ReaderSettings } from '@/core/types';
import { cn } from '@/core/util';
import { sentenceSpans } from '@/core/text/segment';
import { AssetImage } from './AssetImage';

const GAP = 56;

export interface ReflowHandle {
  nextPage: () => void;
  prevPage: () => void;
  gotoBlock: (bi: number) => void;
}

interface Props {
  book: BookMeta;
  chapter: Chapter;
  chapterIndex: number;
  chapters: Chapter[];
  settings: ReaderSettings;
  initialBlock: number;
  initialPageHint: 'first' | 'last' | null;
  page: number;
  translations: Map<string, string>;
  highlights: Set<string>;
  onPageChange: (page: number, pages: number) => void;
  onVisible: (blockIndices: number[]) => void;
  onNeedChapter: (dir: 1 | -1) => void;
  onSentenceTap: (bi: number, si: number, text: string) => void;
  onWordTap: (word: string, x: number, y: number) => void;
  onHighlightTap: (bi: number, si: number, text: string) => void;
  onToggleChrome: () => void;
  onNextChapter: () => void;
  registerHandle: (h: ReflowHandle) => void;
}

export function Reflow({
  book,
  chapter,
  chapterIndex,
  chapters,
  settings,
  initialBlock,
  initialPageHint,
  page,
  translations,
  highlights,
  onPageChange,
  onVisible,
  onNeedChapter,
  onSentenceTap,
  onWordTap,
  onHighlightTap,
  onToggleChrome,
  onNextChapter,
  registerHandle,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [pages, setPages] = useState(1);
  const pageRef = useRef(page);
  const restoreRef = useRef<{ chapter: number; block: number; mode: 'first' | 'last' | 'block' }>({
    chapter: chapterIndex,
    block: initialBlock,
    mode: 'block',
  });
  const lastWheel = useRef(0);
  const touchStart = useRef<{ x: number; y: number; t: number } | null>(null);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorBlockRef = useRef(initialBlock);

  const colW = Math.max(280, Math.min(settings.measure, box.w));

  // 章节切换时同步重置锚点（必须在 layout effect 之前）
  const lastChapter = useRef(chapterIndex);
  if (lastChapter.current !== chapterIndex) {
    lastChapter.current = chapterIndex;
    restoreRef.current = {
      chapter: chapterIndex,
      block: initialBlock,
      mode: initialBlock > 0 ? 'block' : initialPageHint ?? 'first',
    };
    anchorBlockRef.current = initialBlock;
    pageRef.current = 0;
  }

  /* ------------------------------------------------------------ 尺寸测量 */
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    // clientWidth/Height 含 padding，而 .flow 应按内容盒排版，否则窄屏会被裁掉两翼
    const measure = () => {
      const cs = getComputedStyle(el);
      const pl = parseFloat(cs.paddingLeft) || 0;
      const pr = parseFloat(cs.paddingRight) || 0;
      const pt = parseFloat(cs.paddingTop) || 0;
      const pb = parseFloat(cs.paddingBottom) || 0;
      setBox({
        w: Math.max(0, el.clientWidth - pl - pr),
        h: Math.max(0, el.clientHeight - pt - pb),
      });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  const scrollToPage = useCallback(
    (p: number, smooth = true) => {
      const el = scrollRef.current;
      if (!el) return;
      const left = p * (colW + GAP);
      if (Math.abs(el.scrollLeft - left) < 2) return;
      el.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
    },
    [colW],
  );

  /* -------------------------------------------------------------- 分页计算 */
  useLayoutEffect(() => {
    const flow = flowRef.current;
    if (!flow || !box.w) return;
    const total = Math.max(1, Math.round((flow.scrollWidth + GAP) / (colW + GAP)));
    setPages(total);

    const restore = restoreRef.current;
    let target = pageRef.current;
    if (restore.chapter === chapterIndex && restore.mode !== 'first') {
      if (restore.mode === 'last') target = total - 1;
      else {
        const el = flow.querySelector<HTMLElement>(`[data-bi="${restore.block}"]`);
        if (el) {
          const fr = flow.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          target = Math.max(0, Math.round((r.left - fr.left) / (colW + GAP)));
        } else target = 0;
      }
      restoreRef.current = { chapter: chapterIndex, block: -1, mode: 'first' };
    } else {
      // 译文/字号变化导致重新分栏时，尽量让读者眼前的那一段留在原位
      const anchor = anchorBlockRef.current;
      if (anchor > 0) {
        const el = flow.querySelector<HTMLElement>(`[data-bi="${anchor}"]`);
        if (el) {
          const fr = flow.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          target = Math.max(0, Math.round((r.left - fr.left) / (colW + GAP)));
        }
      }
    }
    target = Math.max(0, Math.min(total - 1, target));
    pageRef.current = target;
    const el = scrollRef.current;
    if (el) el.scrollLeft = target * (colW + GAP);
    onPageChange(target, total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterIndex, colW, box.h, box.w, chapter, settings.fontSize, settings.lineHeight, settings.fontFamily, settings.paragraphSpacing, settings.letterSpacing, settings.justify, settings.hyphenate, settings.bilingual, translations]);

  /* ------------------------------------------------------------- 页码同步 */
  useEffect(() => {
    if (pageRef.current !== page) {
      pageRef.current = page;
      scrollToPage(page);
    }
  }, [page, scrollToPage]);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const p = Math.round(el.scrollLeft / (colW + GAP));
    if (p !== pageRef.current) {
      pageRef.current = p;
      onPageChange(p, pages);
    }
  }, [colW, onPageChange, pages]);

  /* ----------------------------------------------------------- 可见内容上报 */
  useEffect(() => {
    const flow = flowRef.current;
    const stage = stageRef.current;
    if (!flow || !stage) return;
    const timer = setTimeout(() => {
      const sr = stage.getBoundingClientRect();
      const list: number[] = [];
      flow.querySelectorAll<HTMLElement>('[data-bi]').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.right > sr.left + 2 && r.left < sr.right - 2 && r.bottom > sr.top && r.top < sr.bottom) {
          list.push(Number(el.dataset.bi));
        }
      });
      const uniq = Array.from(new Set(list));
      const first = uniq.find((i) => i >= 0);
      if (first !== undefined) anchorBlockRef.current = first;
      onVisible(uniq);
    }, 140);
    return () => clearTimeout(timer);
  }, [page, chapterIndex, pages, onVisible]);

  /* ------------------------------------------------------------- 翻页控制 */
  const nextPage = useCallback(() => {
    if (pageRef.current >= pages - 1) onNeedChapter(1);
    else {
      pageRef.current += 1;
      scrollToPage(pageRef.current);
      onPageChange(pageRef.current, pages);
    }
  }, [pages, onNeedChapter, onPageChange, scrollToPage]);

  const prevPage = useCallback(() => {
    if (pageRef.current <= 0) onNeedChapter(-1);
    else {
      pageRef.current -= 1;
      scrollToPage(pageRef.current);
      onPageChange(pageRef.current, pages);
    }
  }, [onNeedChapter, onPageChange, scrollToPage]);

  const gotoBlock = useCallback(
    (bi: number) => {
      const flow = flowRef.current;
      if (!flow) return;
      const el = flow.querySelector<HTMLElement>(`[data-bi="${bi}"]`);
      if (!el) return;
      const fr = flow.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const p = Math.max(0, Math.min(pages - 1, Math.round((r.left - fr.left) / (colW + GAP))));
      pageRef.current = p;
      scrollToPage(p, false);
      onPageChange(p, pages);
    },
    [colW, onPageChange, pages, scrollToPage],
  );

  useEffect(() => {
    registerHandle({ nextPage, prevPage, gotoBlock });
  }, [nextPage, prevPage, gotoBlock, registerHandle]);

  /* ---------------------------------------------------------------- 交互 */
  const handleClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('a')) return;
    const sent = target.closest<HTMLElement>('.sent');
    if (sent) {
      const bi = Number(sent.dataset.bi);
      const si = Number(sent.dataset.si);
      const key = `${chapterIndex}:${bi}:${si}`;
      // 延后一点再响应单击，避免「双击查词」被单击抢先打开分析面板
      if (clickTimer.current) clearTimeout(clickTimer.current);
      clickTimer.current = setTimeout(() => {
        clickTimer.current = null;
        if (highlights.has(key)) onHighlightTap(bi, si, sent.textContent ?? '');
        else onSentenceTap(bi, si, sent.textContent ?? '');
      }, 230);
      return;
    }

    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (x < rect.width * 0.18) {
      prevPage();
      return;
    }
    if (x > rect.width * 0.82) {
      nextPage();
      return;
    }
    if (target.closest('.zh-sent, .zh-para, .chapter-head, .blk-img, .chapter-end')) return;
    onToggleChrome();
  };

  const wordAtPoint = (x: number, y: number): string | null => {
    const range = (document as any).caretRangeFromPoint?.(x, y) as Range | null;
    if (!range) return null;
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return null;
    const text = node.nodeValue ?? '';
    let start = range.startOffset;
    let end = range.startOffset;
    while (start > 0 && /[A-Za-z'’-]/.test(text[start - 1])) start--;
    while (end < text.length && /[A-Za-z'’-]/.test(text[end])) end++;
    const word = text.slice(start, end).replace(/^[’'-]+|[’'-]+$/g, '');
    return word.length > 1 ? word : null;
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
    const word = wordAtPoint(e.clientX, e.clientY);
    if (word) {
      window.getSelection()?.removeAllRanges();
      onWordTap(word, e.clientX, e.clientY);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    touchStart.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    if (e.pointerType !== 'mouse') {
      const { clientX, clientY } = e;
      longPress.current = setTimeout(() => {
        const word = wordAtPoint(clientX, clientY);
        if (word) {
          navigator.vibrate?.(10);
          onWordTap(word, clientX, clientY);
        }
      }, 480);
    }
  };

  const cancelLongPress = () => {
    if (longPress.current) clearTimeout(longPress.current);
    longPress.current = null;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    cancelLongPress();
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || e.pointerType === 'mouse') return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) nextPage();
      else prevPage();
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 4 && Math.abs(e.deltaX) < 4) return;
    const now = Date.now();
    if (now - lastWheel.current < 420) return;
    lastWheel.current = now;
    if (e.deltaY > 0 || e.deltaX > 0) nextPage();
    else prevPage();
  };

  /* ---------------------------------------------------------------- 渲染 */
  const chapterTitle = chapter.title;
  const isFirstChapter = chapterIndex === 0;

  return (
    <div
      className="reflow-stage"
      ref={stageRef}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={cancelLongPress}
      onPointerMove={(e) => {
        if (touchStart.current && Math.abs(e.clientX - touchStart.current.x) > 12) cancelLongPress();
      }}
      onWheel={handleWheel}
    >
      <div className={cn('flow-scroll', `font-${settings.fontFamily}`)} ref={scrollRef} onScroll={onScroll} style={{ width: colW }}>
        <div
          className="flow"
          ref={flowRef}
          style={{
            width: colW,
            height: Math.max(120, box.h),
            columnWidth: `${colW}px`,
            columnGap: `${GAP}px`,
            columnFill: 'auto',
            fontSize: `${settings.fontSize}px`,
            lineHeight: settings.lineHeight,
            letterSpacing: `${settings.letterSpacing}em`,
            textAlign: settings.justify ? 'justify' : 'left',
            hyphens: settings.hyphenate ? 'auto' : 'manual',
            ['--para' as any]: `${settings.paragraphSpacing}em`,
          }}
        >
          <header className="chapter-head" data-bi="-1">
            <div className="ch-kicker">
              {isFirstChapter ? '开篇' : `第 ${chapterIndex + 1} 章`} · {book.title}
            </div>
            <h1>{chapterTitle}</h1>
          </header>

          {chapter.blocks.map((block, bi) => (
            <BlockView
              key={bi}
              block={block}
              bi={bi}
              chapterIndex={chapterIndex}
              mode={settings.bilingual}
              translations={translations}
              highlights={highlights}
              bookId={book.id}
            />
          ))}

          <div className="chapter-end">
            <span className="ornament">❦</span>
            {chapterIndex < chapters.length - 1 ? (
              <button className="link-next" onClick={onNextChapter}>
                下一章 · {chapters[chapterIndex + 1]?.title}
              </button>
            ) : (
              <div className="book-end">全书完</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 块渲染 */

interface BlockProps {
  block: Block;
  bi: number;
  chapterIndex: number;
  mode: 'off' | 'sentence' | 'paragraph' | 'popup';
  translations: Map<string, string>;
  highlights: Set<string>;
  bookId: string;
}

const BlockView = React.memo(function BlockView({ block, bi, chapterIndex, mode, translations, highlights, bookId }: BlockProps) {
  if (block.t === 'hr') return <div className="blk-hr" data-bi={bi} />;
  if (block.t === 'img') return <AssetImage bookId={bookId} src={block.src} alt={block.alt} bi={bi} />;

  if (block.t === 'pre') {
    return (
      <pre className="blk-pre" data-bi={bi}>
        {block.text}
      </pre>
    );
  }

  const spans = sentenceSpans(block.text);
  const paraZh = mode === 'paragraph' ? translations.get(`p:${chapterIndex}:${bi}`) : undefined;

  const content = spans.length ? (
    <>
      {spans.map((s, si) => {
        const zhKey = `s:${chapterIndex}:${bi}:${si}`;
        const zh = mode === 'sentence' ? translations.get(zhKey) : undefined;
        const hl = highlights.has(`${chapterIndex}:${bi}:${si}`);
        return (
          <React.Fragment key={si}>
            <span className={cn('sent', hl && 'is-hl')} data-bi={bi} data-si={si}>
              {renderInline(block.text, s.start, s.end, block.runs)}
            </span>
            {zh ? <span className="zh-sent">{zh}</span> : null}
          </React.Fragment>
        );
      })}
    </>
  ) : (
    block.text
  );

  const cls = cn('blk', `blk-${block.t}`, block.t === 'h' && `blk-h${block.level}`);

  return (
    <>
      {block.t === 'h' ? (
        <h2 className={cls} data-bi={bi} style={{ fontSize: `${hSize(block.level)}em` }}>
          {content}
        </h2>
      ) : block.t === 'q' ? (
        <blockquote className={cls} data-bi={bi}>
          {content}
        </blockquote>
      ) : block.t === 'li' ? (
        <div className={cls} data-bi={bi}>
          <span className="li-mark">{block.ordered ? '·' : '—'}</span>
          {content}
        </div>
      ) : (
        <p className={cls} data-bi={bi}>
          {content}
        </p>
      )}
      {paraZh ? <div className="zh-para">{paraZh}</div> : null}
    </>
  );
});

function hSize(level: number): number {
  return [1.75, 1.45, 1.24, 1.12, 1.04, 1][Math.min(5, Math.max(0, level - 1))] ?? 1;
}

function renderInline(text: string, start: number, end: number, runs?: { start: number; end: number; b?: 1; i?: 1 }[]): React.ReactNode {
  const slice = text.slice(start, end);
  if (!runs || !runs.length) return slice;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  for (const r of runs) {
    const a = Math.max(r.start, start) - start;
    const b = Math.min(r.end, end) - start;
    if (b <= a) continue;
    if (a > cursor) parts.push(slice.slice(cursor, a));
    const chunk = slice.slice(a, b);
    if (r.b) parts.push(<strong key={key++}>{chunk}</strong>);
    else if (r.i) parts.push(<em key={key++}>{chunk}</em>);
    else parts.push(chunk);
    cursor = b;
  }
  if (cursor < slice.length) parts.push(slice.slice(cursor));
  return parts;
}
