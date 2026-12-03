import { idb, STORES } from '@/core/idb';

const urlCache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

function key(bookId: string, path: string) {
  return `${bookId}::${path}`;
}

export async function putAsset(bookId: string, path: string, blob: Blob): Promise<void> {
  await idb.put(STORES.files, blob, `asset:${key(bookId, path)}`);
}

export async function getAssetUrl(bookId: string, path: string): Promise<string | null> {
  const k = key(bookId, path);
  const cached = urlCache.get(k);
  if (cached) return cached;
  const inflight = pending.get(k);
  if (inflight) return inflight;
  const p = (async () => {
    const blob = await idb.get<Blob>(STORES.files, `asset:${k}`);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    urlCache.set(k, url);
    return url;
  })();
  pending.set(k, p);
  const url = await p;
  pending.delete(k);
  return url;
}

export function releaseBookAssets(bookId: string): void {
  for (const [k, url] of urlCache) {
    if (k.startsWith(`${bookId}::`)) {
      URL.revokeObjectURL(url);
      urlCache.delete(k);
    }
  }
  const cover = coverCache.get(bookId);
  if (cover) {
    URL.revokeObjectURL(cover);
    coverCache.delete(bookId);
  }
}

const coverCache = new Map<string, string>();

export function coverUrl(bookId: string, blob: Blob | null | undefined): string | null {
  if (!blob) return null;
  const hit = coverCache.get(bookId);
  if (hit) return hit;
  const url = URL.createObjectURL(blob);
  coverCache.set(bookId, url);
  return url;
}
