import puppeteer from 'puppeteer-core';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const profile = process.env.BABEL_PROFILE;
if (!profile) throw new Error('BABEL_PROFILE missing');
const failures = [];
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures.push(name);
};

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9223', defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((p) => p.url().includes('index.html')) ?? pages[0];
await page.waitForSelector('.sidebar', { timeout: 30000 });

const bridge = await page.evaluate(() => ({
  isElectron: !!window.babel?.isElectron,
  hasSecretSet: typeof window.babel?.secretSet === 'function',
  hasSecretHas: typeof window.babel?.secretHas === 'function',
  hasSecretGet: typeof window.babel?.secretGet === 'function',
  hasGenericRequest: typeof window.babel?.request === 'function',
}));
check('preload 暴露 secretSet/secretHas', bridge.hasSecretSet && bridge.hasSecretHas, JSON.stringify(bridge));
check('preload 不再暴露 secretGet', bridge.hasSecretGet === false, JSON.stringify(bridge));
check('preload 不再暴露通用 request', bridge.hasGenericRequest === false, JSON.stringify(bridge));

const saved = await page.evaluate(async () => {
  await window.babel.secretSet('ai.apiKey.deepseek', 'sk-electron-legacy');
  await window.babel.secretSet('sync.password', 'dav-electron-pass');
  return {
    ai: await window.babel.secretHas('ai.apiKey.deepseek'),
    sync: await window.babel.secretHas('sync.password'),
  };
});
check('safeStorage 写入后 has 为 true', saved.ai && saved.sync, JSON.stringify(saved));

// 写入 v1 明文设置，重载后应迁移到 safeStorage
await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const t = db.transaction('settings', 'readwrite');
    t.objectStore('settings').put({
      key: 'app',
      value: {
        ai: { provider: 'deepseek', apiKey: 'sk-electron-legacy' },
        sync: { password: 'dav-electron-pass' },
        reader: {},
        anki: {},
        ui: {},
      },
    });
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
  });
});
await page.reload({ waitUntil: 'networkidle2' });
await page.waitForSelector('.sidebar', { timeout: 30000 });

const after = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const get = (store, key) =>
    new Promise((res, rej) => {
      const t = db.transaction(store, 'readonly');
      const q = t.objectStore(store).get(key);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
  return {
    settings: await get('settings', 'app'),
    ai: await window.babel.secretHas('ai.apiKey.deepseek'),
    sync: await window.babel.secretHas('sync.password'),
  };
});
check('迁移后 settings 无明文 Key', after.settings?.value?.ai?.apiKey === undefined);
check('迁移后 settings 无明文同步密码', after.settings?.value?.sync?.password === undefined);
check('迁移后 Key 仍可被主进程识别', after.ai === true, String(after.ai));
check('迁移后同步密码仍可被主进程识别', after.sync === true, String(after.sync));

const secretFile = resolve(profile, 'secrets.json');
check('secrets.json 已生成', existsSync(secretFile), secretFile);
if (existsSync(secretFile)) {
  const raw = readFileSync(secretFile, 'utf8');
  check('secrets.json 不含明文 Key', !raw.includes('sk-electron-legacy'));
  check('secrets.json 不含明文同步密码', !raw.includes('dav-electron-pass'));
  check('secrets.json 标记为加密', raw.includes('"enc":true') || raw.includes('"enc": true'), raw.slice(0, 160));
}

await browser.disconnect();
if (failures.length) {
  console.error('\nFAILED:', failures.join(' | '));
  process.exit(1);
}
console.log('\nALL ELECTRON CHECKS PASSED');
