/** 轻量 IndexedDB 封装：无外部依赖，Electron / Android WebView 通用。 */

const DB_NAME = 'babel-reader';
const DB_VERSION = 3;

export const STORES = {
  books: 'books',
  contents: 'contents',
  files: 'files',
  progress: 'progress',
  vocab: 'vocab',
  /** 每次评级的不可变日志，供 FSRS 统计与以后优化参数 */
  reviewLogs: 'reviewLogs',
  highlights: 'highlights',
  settings: 'settings',
  aiCache: 'aiCache',
  meta: 'meta',
  /** 凭据单独存放，绝不进入 settings 的持久化/备份/同步链路 */
  secrets: 'secrets',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.books)) db.createObjectStore(STORES.books, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.contents)) db.createObjectStore(STORES.contents, { keyPath: 'bookId' });
      if (!db.objectStoreNames.contains(STORES.files)) db.createObjectStore(STORES.files);
      if (!db.objectStoreNames.contains(STORES.progress)) db.createObjectStore(STORES.progress, { keyPath: 'bookId' });
      if (!db.objectStoreNames.contains(STORES.vocab)) {
        const s = db.createObjectStore(STORES.vocab, { keyPath: 'id' });
        s.createIndex('lemma', 'lemma');
        s.createIndex('due', 'due');
      }
      if (!db.objectStoreNames.contains(STORES.reviewLogs)) {
        const s = db.createObjectStore(STORES.reviewLogs, { keyPath: 'id' });
        s.createIndex('vocabId', 'vocabId');
        s.createIndex('reviewedAt', 'reviewedAt');
      }
      if (!db.objectStoreNames.contains(STORES.highlights)) {
        const s = db.createObjectStore(STORES.highlights, { keyPath: 'id' });
        s.createIndex('bookId', 'bookId');
      }
      if (!db.objectStoreNames.contains(STORES.settings)) db.createObjectStore(STORES.settings, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORES.aiCache)) db.createObjectStore(STORES.aiCache, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORES.meta)) db.createObjectStore(STORES.meta, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORES.secrets)) db.createObjectStore(STORES.secrets, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
    req.onblocked = () => {
      dbPromise = null;
      reject(new Error('数据库正在被另一个窗口占用，请关闭其他标签页后重试'));
    };
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        let result!: T;
        let settled = false;
        const fail = (e: unknown) => {
          if (settled) return;
          settled = true;
          reject(e instanceof Error ? e : new Error(String(e ?? 'IndexedDB 事务失败')));
        };
        t.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve(result);
        };
        t.onerror = () => fail(t.error);
        t.onabort = () => fail(t.error);
        try {
          const req = fn(t.objectStore(store));
          req.onsuccess = () => {
            result = req.result as T;
          };
          req.onerror = () => fail(req.error);
        } catch (e) {
          try {
            t.abort();
          } catch {
            /* ignore */
          }
          fail(e);
        }
      }),
  );
}

/** 跨多个 store 的单个事务：任何一个写入失败，整组回滚。 */
export function runTransaction(stores: StoreName[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => void): Promise<void> {
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction(stores, mode);
        let settled = false;
        const fail = (e: unknown) => {
          if (settled) return;
          settled = true;
          reject(e instanceof Error ? e : new Error(String(e ?? 'IndexedDB 事务失败')));
        };
        t.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        t.onerror = () => fail(t.error);
        t.onabort = () => fail(t.error);
        try {
          fn(t);
        } catch (e) {
          try {
            t.abort();
          } catch {
            /* ignore */
          }
          fail(e);
        }
      }),
  );
}

export const idb = {
  get<T = any>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
    return tx<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
  },
  getAll<T = any>(store: StoreName): Promise<T[]> {
    return tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
  },
  put<T = any>(store: StoreName, value: T, key?: IDBValidKey): Promise<IDBValidKey> {
    return tx<IDBValidKey>(store, 'readwrite', (s) => (key === undefined ? s.put(value as any) : s.put(value as any, key)));
  },
  del(store: StoreName, key: IDBValidKey): Promise<undefined> {
    return tx<undefined>(store, 'readwrite', (s) => s.delete(key) as unknown as IDBRequest<undefined>);
  },
  clear(store: StoreName): Promise<undefined> {
    return tx<undefined>(store, 'readwrite', (s) => s.clear() as unknown as IDBRequest<undefined>);
  },
  count(store: StoreName): Promise<number> {
    return tx<number>(store, 'readonly', (s) => s.count());
  },
};

/** 估算已用存储空间（字节） */
export async function storageEstimate(): Promise<{ usage: number; quota: number }> {
  if (navigator.storage?.estimate) {
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  }
  return { usage: 0, quota: 0 };
}
