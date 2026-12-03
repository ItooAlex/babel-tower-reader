import React, { useMemo, useState } from 'react';
import { useApp } from '@/core/store';
import { useImport } from '@/ui/useImport';
import { BookCover, ProgressRing } from '@/ui/components/BookCover';
import { Button, EmptyState, IconButton, Select, TextInput } from '@/ui/components/ui';
import { Icon } from '@/ui/components/Icon';
import { cn, relativeTime } from '@/core/util';
import { isLegacyPdfBook, type BookMeta } from '@/core/types';

type SortKey = 'recent' | 'added' | 'title' | 'author';

export default function Library() {
  const books = useApp((s) => s.books);
  const progress = useApp((s) => s.progress);
  const vocab = useApp((s) => s.vocab);
  const openBook = useApp((s) => s.openBook);
  const removeBook = useApp((s) => s.removeBook);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const { pickAndImport, handleFiles } = useImport();

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('recent');
  const [dragging, setDragging] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<BookMeta | null>(null);

  const view = settings.ui.libraryView;
  const readableBooks = books.filter((b) => !isLegacyPdfBook(b));
  const legacyPdfCount = books.length - readableBooks.length;

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = books.filter((b) => !q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q));
    list = [...list].sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title, 'zh');
      if (sort === 'author') return (a.author || 'zzz').localeCompare(b.author || 'zzz', 'zh');
      if (sort === 'added') return b.addedAt - a.addedAt;
      return (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt);
    });
    return list;
  }, [books, query, sort]);

  const current = useMemo(() => {
    const withProgress = readableBooks
      .map((b) => ({ b, p: progress[b.id] }))
      .filter((x) => x.p)
      .sort((x, y) => (y.p!.updatedAt ?? 0) - (x.p!.updatedAt ?? 0));
    return withProgress[0] ?? (readableBooks[0] ? { b: readableBooks[0], p: undefined } : null);
  }, [readableBooks, progress]);

  const readCount = readableBooks.filter((b) => (progress[b.id]?.percent ?? 0) > 0.98).length;

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) await handleFiles(files);
  };

  return (
    <div
      className="library page"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="page-head">
        <div>
          <h1>书架</h1>
          <p className="sub">
            {readableBooks.length} 本藏书{legacyPdfCount ? ` · ${legacyPdfCount} 本旧 PDF 待移除` : ''} · {readCount} 本读完 · {vocab.length} 个生词
          </p>
        </div>
        <div className="head-actions">
          <div className="search">
            <Icon name="search" size={16} />
            <TextInput placeholder="搜索书名或作者" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <Button variant="primary" icon="plus" onClick={pickAndImport}>
            导入书籍
          </Button>
        </div>
      </header>

      {current && (
        <section className="continue" onClick={() => openBook(current.b.id)}>
          <BookCover book={current.b} className="continue-cover" compact />
          <div className="continue-body">
            <div className="continue-kicker">
              <Icon name="clock" size={13} />
              {current.p ? `上次阅读 · ${relativeTime(current.p.updatedAt)}` : '尚未开始'}
            </div>
            <h2>{current.b.title}</h2>
            <div className="continue-author">{current.b.author || '未知作者'}</div>
            <div className="continue-bar">
              <div className="bar">
                <i style={{ width: `${Math.round((current.p?.percent ?? 0) * 100)}%` }} />
              </div>
              <span>{Math.round((current.p?.percent ?? 0) * 100)}%</span>
            </div>
            <div className="continue-cta">
              <Button variant="primary" size="sm" iconRight="right">
                {current.p ? '继续阅读' : '开始阅读'}
              </Button>
              <span className="continue-meta">
                {current.b.format.toUpperCase()} · {current.b.chapterCount} 章
              </span>
            </div>
          </div>
          <div className="continue-art" aria-hidden="true">
            <span>Aa</span>
          </div>
        </section>
      )}

      <div className="lib-toolbar">
        <div className="lib-count">{sorted.length} 本</div>
        <div className="lib-tools">
          <Select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="select-sm">
            <option value="recent">最近阅读</option>
            <option value="added">最近添加</option>
            <option value="title">书名</option>
            <option value="author">作者</option>
          </Select>
          <div className="view-toggle">
            <IconButton
              name="grid"
              label="网格"
              active={view === 'grid'}
              onClick={() => updateSettings((s) => void (s.ui.libraryView = 'grid'))}
            />
            <IconButton
              name="rows"
              label="列表"
              active={view === 'list'}
              onClick={() => updateSettings((s) => void (s.ui.libraryView = 'list'))}
            />
          </div>
        </div>
      </div>

      {sorted.length === 0 ? (
        <EmptyState
          icon="books"
          title={books.length ? '没有匹配的书' : '书架还是空的'}
          desc={books.length ? '换个关键词试试' : '支持 EPUB / TXT / Markdown / HTML / FB2，直接拖进来也可以'}
          action={
            !books.length ? (
              <Button variant="primary" icon="plus" onClick={pickAndImport}>
                选择文件
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className={cn('book-grid', view === 'list' && 'is-list')}>
          {sorted.map((book) => {
            const p = progress[book.id];
            const pct = p?.percent ?? 0;
            return (
              <article key={book.id} className="book-card" onClick={() => openBook(book.id)}>
                <div className="book-cover-wrap">
                  <BookCover book={book} />
                  <span className="fmt-badge">{book.format.toUpperCase()}</span>
                  {pct > 0 && (
                    <span className="card-progress">
                      <ProgressRing value={pct} />
                      <em>{Math.round(pct * 100)}%</em>
                    </span>
                  )}
                  <button
                    className="card-menu"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuFor(menuFor === book.id ? null : book.id);
                    }}
                    aria-label="更多"
                  >
                    <Icon name="more" size={16} />
                  </button>
                  {menuFor === book.id && (
                    <div className="card-pop" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => {
                          setConfirmDelete(book);
                          setMenuFor(null);
                        }}
                      >
                        <Icon name="trash" size={15} /> 从书架移除
                      </button>
                    </div>
                  )}
                </div>
                <div className="book-info">
                  <h3 title={book.title}>{book.title}</h3>
                  <p>{book.author || '未知作者'}</p>
                  <div className="book-meta">
                    {isLegacyPdfBook(book) ? (
                      <span>PDF · 已停止支持</span>
                    ) : (
                      <span>{book.wordCount > 0 ? `${(book.wordCount / 1000).toFixed(0)}k 词` : `${book.chapterCount} 章`}</span>
                    )}
                    {p && <span>{relativeTime(p.updatedAt)}</span>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {dragging && (
        <div className="drop-overlay">
          <div className="drop-box">
            <Icon name="upload" size={30} />
            <strong>松手导入</strong>
            <span>EPUB · TXT · MD · HTML · FB2</span>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDelete(null)}>
          <div className="modal" style={{ width: 420 }}>
            <header className="modal-head">
              <h3>移除这本书？</h3>
              <IconButton name="close" label="关闭" onClick={() => setConfirmDelete(null)} />
            </header>
            <div className="modal-body">
              <p className="confirm-text">
                《{confirmDelete.title}》及其阅读进度会从本机删除，生词与摘录会保留。
              </p>
            </div>
            <footer className="modal-foot">
              <Button onClick={() => setConfirmDelete(null)}>取消</Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await removeBook(confirmDelete.id);
                  setConfirmDelete(null);
                }}
              >
                删除
              </Button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
