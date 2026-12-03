import { idb, STORES } from '@/core/idb';
import { platform } from '@/core/util';
import { androidSecureStore } from '@/core/secure-store';

/**
 * 凭据存储。
 *
 * 设计原则：凭据不是设置。
 * - 绝不进入 AppSettings、备份、同步 state 或任何导出文件；
 * - Electron 下渲染进程只有“是否已配置”的布尔查询和写入口，没有读取入口；
 *   真正的读取、鉴权头构造与请求都在主进程完成；
 * - Web/Android 退回应用私有存储；Android 用 Keystore AES-GCM 加密，
 *   但 WebView 发起请求时仍会在 JS 层持有明文，完整原生 broker 尚未完成；
 * - 按服务商分区，切换 provider 不会把 A 家的 Key 发给 B 家。
 */

export const SYNC_PASSWORD_KEY = 'sync.password';

export function aiKeyFor(provider: string): string {
  return `ai.apiKey.${provider || 'custom'}`;
}

interface SecretRecord {
  key: string;
  value: string;
}

const cache = new Map<string, string>();

function bridge() {
  return typeof window !== 'undefined' ? window.babel : undefined;
}

async function readFallback(key: string): Promise<string> {
  if (platform.isAndroid) {
    try {
      return await androidSecureStore.get(key);
    } catch {
      /* 旧安装没有插件时退回 IndexedDB，迁移时再搬进 Keystore */
    }
  }
  const rec = await idb.get<SecretRecord>(STORES.secrets, key);
  return rec?.value ?? '';
}

/**
 * 仅 Web/Android 的直接请求路径使用。
 * Electron 下必须由主进程读取，渲染进程调用会直接失败，避免把明文 Key 带进 JS。
 */
export async function getSecret(key: string): Promise<string> {
  if (platform.isElectron) throw new Error('Electron 下密钥只能由主进程读取');
  if (cache.has(key)) return cache.get(key) as string;
  const value = await readFallback(key);
  cache.set(key, value);
  return value;
}

export async function hasSecret(key: string): Promise<boolean> {
  const b = bridge();
  if (platform.isElectron && b?.secretHas) {
    try {
      return !!(await b.secretHas(key));
    } catch {
      return false;
    }
  }
  if (platform.isAndroid) {
    try {
      if (await androidSecureStore.has(key)) return true;
    } catch {
      /* 旧安装退回 IndexedDB */
    }
  }
  return (await readFallback(key)).length > 0;
}

export async function setSecret(key: string, value: string): Promise<void> {
  const b = bridge();
  if (platform.isElectron) {
    if (!b?.secretSet) throw new Error('系统凭据库不可用，密钥未保存');
    const saved = await b.secretSet(key, value);
    if (!saved) throw new Error('系统凭据库不可用，密钥未保存');
    return;
  }
  if (platform.isAndroid) {
    try {
      if (value) await androidSecureStore.set(key, value);
      else await androidSecureStore.remove(key);
      cache.set(key, value);
      return;
    } catch {
      throw new Error('Android Keystore 不可用，密钥未保存');
    }
  }
  cache.set(key, value);
  if (value) await idb.put(STORES.secrets, { key, value });
  else await idb.del(STORES.secrets, key);
}

export async function clearSecret(key: string): Promise<void> {
  await setSecret(key, '');
}

/** 应用启动时调用：把 v1 里混在 settings 的明文凭据搬到独立存储。 */
export async function initSecrets(): Promise<void> {
  await migrateLegacySecrets();
}

async function migrateLegacySecrets(): Promise<void> {
  const rec = await idb.get<{ key: string; value: any }>(STORES.settings, 'app');
  const value = rec?.value;
  if (!value) return;

  const legacyKey = typeof value.ai?.apiKey === 'string' ? value.ai.apiKey.trim() : '';
  const legacyPassword = typeof value.sync?.password === 'string' ? value.sync.password : '';
  if (!legacyKey && !legacyPassword) return;

  if (legacyKey) {
    const provider = typeof value.ai?.provider === 'string' && value.ai.provider ? value.ai.provider : 'deepseek';
    await setSecret(aiKeyFor(provider), legacyKey);
  }
  if (legacyPassword) await setSecret(SYNC_PASSWORD_KEY, legacyPassword);

  const next = { ...value, ai: { ...value.ai }, sync: { ...value.sync } };
  delete next.ai.apiKey;
  delete next.sync.password;
  await idb.put(STORES.settings, { key: 'app', value: next });
}
