import { registerPlugin } from '@capacitor/core';

interface SecureStorePlugin {
  get(opts: { key: string }): Promise<{ value: string }>;
  set(opts: { key: string; value: string }): Promise<{ ok: boolean }>;
  has(opts: { key: string }): Promise<{ value: boolean }>;
  remove(opts: { key: string }): Promise<{ ok: boolean }>;
}

const SecureStore = registerPlugin<SecureStorePlugin>('SecureStore');

export const androidSecureStore = {
  async get(key: string): Promise<string> {
    const res = await SecureStore.get({ key });
    return typeof res?.value === 'string' ? res.value : '';
  },
  async set(key: string, value: string): Promise<void> {
    await SecureStore.set({ key, value });
  },
  async has(key: string): Promise<boolean> {
    const res = await SecureStore.has({ key });
    return !!res?.value;
  },
  async remove(key: string): Promise<void> {
    await SecureStore.remove({ key });
  },
};
