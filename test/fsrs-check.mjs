import puppeteer from 'puppeteer-core';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shots = resolve(here, 'shots');
mkdirSync(shots, { recursive: true });
const profile = resolve(here, 'tmp-fsrs-profile');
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
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('[console] ' + m.text());
});
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const clickText = async (selector, text) => {
  const ok = await page.evaluate(
    (sel, t) => {
      const el = [...document.querySelectorAll(sel)].find((x) => x.textContent?.includes(t));
      el?.click();
      return !!el;
    },
    selector,
    text,
  );
  if (!ok) throw new Error(`not found: ${selector} ${text}`);
  await wait(350);
};

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForSelector('.sidebar', { timeout: 20000 });

// 写入一张旧 SM-2 卡（有间隔）和一张全新卡，模拟升级后的真实数据。
await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const now = Date.now();
  const entries = [
    {
      id: 'v_legacy',
      lemma: 'legacy',
      surface: 'legacy',
      zh: '旧卡',
      tags: [],
      createdAt: now - 10 * 86400000,
      updatedAt: now - 86400000,
      due: now - 86400000,
      interval: 5,
      ease: 2.5,
      reps: 3,
      lapses: 1,
    },
    {
      id: 'v_new',
      lemma: 'novel',
      surface: 'novel',
      zh: '新卡',
      tags: [],
      createdAt: now,
      updatedAt: now,
      due: now,
      interval: 0,
      ease: 2.5,
      reps: 0,
      lapses: 0,
    },
  ];
  await new Promise((res, rej) => {
    const tx = db.transaction('vocab', 'readwrite');
    for (const e of entries) tx.objectStore('vocab').put(e);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  db.close();
});

await page.reload({ waitUntil: 'networkidle2' });
await page.waitForSelector('.sidebar', { timeout: 20000 });
await clickText('.nav-item', '复习');
await page.waitForSelector('.review-card', { timeout: 10000 });

const first = await page.evaluate(() => ({
  word: document.querySelector('.review-word')?.textContent?.trim(),
  badges: [...document.querySelectorAll('.review-badges span')].map((x) => x.textContent?.trim()),
}));
console.log('first card', JSON.stringify(first));
await page.screenshot({ path: resolve(shots, 'fsrs-review.png') });

await page.click('.reveal-btn');
await wait(200);
const labels = await page.$$eval('.grade-row .grade', (els) => els.map((x) => x.textContent?.trim()));
console.log('grade labels', JSON.stringify(labels));
await page.click('.grade-good');
await wait(800);

const afterLegacy = await page.evaluate(async () => {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const db = await open();
  const get = (store, key) => new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const count = (store) => new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).count();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const v = await get('vocab', 'v_legacy');
  const n = await count('reviewLogs');
  db.close();
  return { fsrs: v?.fsrs, due: v?.due, interval: v?.interval, logs: n };
});
console.log('after legacy', JSON.stringify(afterLegacy));

// 第二张应是没有 FSRS 历史的新词；用“简单”毕业。
const second = await page.evaluate(() => document.querySelector('.review-word')?.textContent?.trim());
await page.click('.reveal-btn');
await wait(200);
await page.click('.grade-easy');
await wait(800);

const afterAll = await page.evaluate(async () => {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const db = await open();
  const get = (store, key) => new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const all = (store) => new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const v = await get('vocab', 'v_new');
  const logs = await all('reviewLogs');
  db.close();
  return { fsrs: v?.fsrs, due: v?.due, logs: logs.map((x) => ({ id: x.id, rating: x.rating, vocabId: x.vocabId })) };
});
console.log('second', JSON.stringify(second));
console.log('after all', JSON.stringify(afterAll));

// 设置页应能看到 FSRS 参数。
await clickText('.nav-item', '设置');
await clickText('.settings-nav button', '生词复习');
const settingsText = await page.evaluate(() => document.querySelector('.settings-section')?.textContent?.replace(/\s+/g, ' ').trim());
console.log('settings', settingsText?.slice(0, 220));
await page.screenshot({ path: resolve(shots, 'fsrs-settings.png') });

// 目标记忆率滑杆应立即写入设置并重建调度器。
await page.evaluate(() => {
  const slider = document.querySelector('.settings-section input[type="range"]');
  if (!(slider instanceof HTMLInputElement)) throw new Error('retention slider not found');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(slider, '95');
  slider.dispatchEvent(new Event('input', { bubbles: true }));
});
await wait(700);
const savedSrs = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const rec = await new Promise((res, rej) => {
    const r = db.transaction('settings').objectStore('settings').get('app');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  db.close();
  return rec?.value?.srs;
});
console.log('saved srs', JSON.stringify(savedSrs));
console.log('errors', errors.length ? errors.join('\n') : 'none');

await browser.close();
rmSync(profile, { recursive: true, force: true });
