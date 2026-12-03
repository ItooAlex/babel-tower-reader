import puppeteer from 'puppeteer-core';
import { rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const profile = resolve(here, 'tmp-sync-profile');
rmSync(profile, { recursive: true, force: true });

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:4173';
const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  userDataDir: profile,
  args: ['--no-sandbox', '--window-size=1440,900'],
  defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clickText = async (selector, text) => {
  const ok = await page.evaluate((sel, t) => {
    const el = [...document.querySelectorAll(sel)].find((x) => x.textContent?.includes(t));
    el?.click();
    return !!el;
  }, selector, text);
  if (!ok) throw new Error(`not found: ${selector} ${text}`);
  await wait(300);
};

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForSelector('.sidebar', { timeout: 20000 });
await clickText('.nav-item', '设置');
await clickText('.settings-nav button', '同步');

const initial = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('立即同步'));
  const autoLabel = [...document.querySelectorAll('label.typo-switch')].find((l) => l.textContent?.includes('启动时自动同步'));
  const remote = document.querySelector('input[placeholder="/BabelReader"]');
  return {
    syncButtonDisabled: !!btn?.disabled,
    autoSwitchDisabled: !!autoLabel?.querySelector('button.switch')?.disabled,
    remoteDir: remote?.value,
    folderOption: [...document.querySelectorAll('.segmented button')].some((b) => b.textContent?.includes('本地文件夹')),
  };
});
console.log('initial', JSON.stringify(initial));

// 写入一份 v1.0.1 形态的旧设置：folder 同时承载本地路径，且没有 remoteDir/localFolder
await page.evaluate(async () => {
  const open = () => new Promise((res, rej) => { const r = indexedDB.open('babel-reader'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const db = await open();
  const get = (store, key) => new Promise((res, rej) => { const r = db.transaction(store).objectStore(store).get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const cur = await get('settings', 'app');
  const value = cur?.value ?? {};
  value.sync = { ...(value.sync ?? {}), kind: 'folder', folder: 'C:\\SyncTest' };
  delete value.sync.remoteDir;
  delete value.sync.localFolder;
  await new Promise((res, rej) => {
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ key: 'app', value });
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  db.close();
});

await page.reload({ waitUntil: 'networkidle2' });
await page.waitForSelector('.sidebar', { timeout: 20000 });
await clickText('.nav-item', '设置');
await clickText('.settings-nav button', '同步');
const migrated = await page.evaluate(() => {
  const inputs = [...document.querySelectorAll('input')];
  const folder = inputs.find((i) => i.value?.startsWith('C:\\SyncTest'));
  const remote = inputs.find((i) => i.placeholder === '/BabelReader');
  const selected = [...document.querySelectorAll('.segmented .seg-item.is-active')].map((b) => b.textContent?.trim());
  return { folder: folder?.value, remoteDir: remote?.value, selected };
});
console.log('migrated', JSON.stringify(migrated));
console.log('errors', errors.length ? errors.join('\n') : 'none');

await browser.close();
rmSync(profile, { recursive: true, force: true });
