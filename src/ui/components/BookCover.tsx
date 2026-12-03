import React, { useMemo } from 'react';
import type { BookMeta } from '@/core/types';
import { coverUrl } from '@/core/assets';
import { cn } from '@/core/util';

export function BookCover({ book, className, compact }: { book: BookMeta; className?: string; compact?: boolean }) {
  const url = useMemo(() => coverUrl(book.id, book.cover), [book.id, book.cover]);
  const style = {
    ['--h' as any]: String(book.hue),
  } as React.CSSProperties;

  if (url) {
    return (
      <div className={cn('cover', className)} style={style}>
        <img src={url} alt={book.title} loading="lazy" />
        <span className="cover-sheen" />
      </div>
    );
  }

  return (
    <div className={cn('cover cover-gen', className)} style={style}>
      <div className="cover-frame" />
      <div className="cover-mark">BABEL</div>
      <div className="cover-title">{book.title}</div>
      {book.author && !compact && <div className="cover-author">{book.author}</div>}
      <span className="cover-sheen" />
    </div>
  );
}

export function ProgressRing({ value, size = 26 }: { value: number; size?: number }) {
  const r = (size - 3) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="ring" viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth="2" opacity="0.18" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0.02, Math.min(1, value)))}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}
