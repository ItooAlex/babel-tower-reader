import React, { useEffect, useState } from 'react';
import { getAssetUrl } from '@/core/assets';

export function AssetImage({ bookId, src, alt, bi }: { bookId: string; src: string; alt?: string; bi: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (src.startsWith('asset:')) {
      getAssetUrl(bookId, src.slice(6)).then((u) => alive && setUrl(u));
    } else {
      setUrl(src);
    }
    return () => {
      alive = false;
    };
  }, [bookId, src]);

  if (!url) return <div className="blk-img is-empty" data-bi={bi} aria-hidden="true" />;
  return (
    <figure className="blk-img" data-bi={bi}>
      <img src={url} alt={alt || ''} loading="lazy" />
      {alt ? <figcaption>{alt}</figcaption> : null}
    </figure>
  );
}

export function speak(text: string, lang = 'en-US', rate = 0.92) {
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find((v) => /en-(US|GB)/.test(v.lang) && /natural|premium|siri|google/i.test(v.name)) ?? voices.find((v) => v.lang.startsWith('en'));
    if (preferred) u.voice = preferred;
    window.speechSynthesis.speak(u);
  } catch {
    /* ignore */
  }
}
