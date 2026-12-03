import React, { useMemo, useState } from 'react';
import { useApp } from '@/core/store';
import { removeHighlight, saveHighlight } from '@/core/storage';
import { Button, EmptyState, Modal, TextArea, TextInput } from '@/ui/components/ui';
import { Icon } from '@/ui/components/Icon';
import { cn, relativeTime } from '@/core/util';
import { saveText } from '@/core/fileio';
import type { Highlight } from '@/core/types';

export default function NotesView() {
  const highlights = useApp((s) => s.highlights);
  const refresh = useApp((s) => s.refreshHighlights);
  const openBookAt = useApp((s) => s.openBookAt);
  const toast = useApp((s) => s.toast);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Highlight | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return highlights;
    return highlights.filter((h) => h.sentence.toLowerCase().includes(q) || (h.note ?? '').toLowerCase().includes(q) || h.bookTitle.toLowerCase().includes(q));
  }, [highlights, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, Highlight[]>();
    for (const h of filtered) {
      const list = map.get(h.bookTitle) ?? [];
      list.push(h);
      map.set(h.bookTitle, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const exportMd = async () => {
    const lines: string[] = ['# 巴别塔阅读 · 摘录', ''];
    for (const [book, list] of grouped) {
      lines.push(`## ${book}`, '');
      for (const h of list) {
        lines.push(`> ${h.sentence}`, '');
        if (h.translated) lines.push(`${h.translated}`, '');
        if (h.note) lines.push(`**笔记**：${h.note}`, '');
        lines.push(`<sub>${h.chapterTitle} · ${new Date(h.createdAt).toLocaleDateString()}</sub>`, '');
      }
    }
    await saveText(lines.join('\n'), { filename: '巴别塔摘录.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
    toast('已导出摘录', 'success');
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>摘录</h1>
          <p className="sub">收藏的句子与笔记，共 {highlights.length} 条</p>
        </div>
        <div className="head-actions">
          <div className="search">
            <Icon name="search" size={16} />
            <TextInput placeholder="搜索句子或笔记" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <Button icon="download" onClick={exportMd} disabled={!highlights.length}>
            导出 Markdown
          </Button>
        </div>
      </header>

      {!filtered.length ? (
        <EmptyState
          icon="notes"
          title={highlights.length ? '没有匹配的摘录' : '还没有摘录'}
          desc={highlights.length ? '换个关键词试试' : '阅读时点选句子，在 AI 面板点「摘录」即可收藏'}
        />
      ) : (
        <div className="notes-list">
          {grouped.map(([book, list]) => (
            <section key={book} className="notes-group">
              <h3>
                {book}
                <span>{list.length}</span>
              </h3>
              {list.map((h) => (
                <article key={h.id} className={cn('note-card', `note-${h.color}`)}>
                  <p className="note-sentence">{h.sentence}</p>
                  {h.translated && <p className="note-zh">{h.translated}</p>}
                  {h.note && (
                    <p className="note-mine">
                      <span>笔记</span>
                      {h.note}
                    </p>
                  )}
                  <div className="note-foot">
                    <button className="note-loc" onClick={() => openBookAt(h.bookId, h.chapterIndex, h.blockIndex)}>
                      <Icon name="book" size={13} /> {h.chapterTitle} · 跳回原文
                    </button>
                    <span className="note-time">{relativeTime(h.createdAt)}</span>
                    <div className="note-actions">
                      <button
                        onClick={() => {
                          setEditing(h);
                          setNoteDraft(h.note ?? '');
                        }}
                        title="编辑笔记"
                      >
                        <Icon name="edit" size={15} />
                      </button>
                      <button
                        onClick={async () => {
                          await removeHighlight(h.id);
                          await refresh();
                          toast('已删除');
                        }}
                        title="删除"
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </section>
          ))}
        </div>
      )}

      {editing && (
        <Modal
          open
          onClose={() => setEditing(null)}
          title="编辑笔记"
          width={520}
          footer={
            <>
              <Button onClick={() => setEditing(null)}>取消</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  await saveHighlight({ ...editing, note: noteDraft, updatedAt: Date.now() });
                  await refresh();
                  setEditing(null);
                  toast('已保存', 'success');
                }}
              >
                保存
              </Button>
            </>
          }
        >
          <p className="modal-quote">{editing.sentence}</p>
          <TextArea rows={5} value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} placeholder="写下你的想法…" autoFocus />
        </Modal>
      )}
    </div>
  );
}
