// 打包后的 Electron file:// 环境里验证 FSRS：老卡徽章、评级落库、复习日志。
import puppeteer from 'puppeteer-core';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures.push(name);
};

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9223', defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((p) => p.url().includes('index.html')) ?? pages[0];
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('[console] ' + m.text());
});
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
await page.waitForSelector('.sidebar', { timeout: 30000 });

// 写入一张旧 SM-2 卡。ID 带时间，避免污染同 profile 的重复执行。
const id = 'v_electron_' + Date.now();
await page.evaluate(async (vocabId) => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const now = Date.now();
  await new Promise((res, rej) => {
    const tx = db.transaction('vocab', 'readwrite');
    tx.objectStore('vocab').put({
      id: vocabId,
      lemma: 'legacy-electron',
      surface: 'legacy-electron',
      zh: '打包环境旧卡',
      tags: [],
      createdAt: now - 5 * 86400000,
      updatedAt: now,
      due: now - 86400000,
      interval: 5,
      ease: 2.5,
      reps: 3,
      lapses: 0,
    });
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  db.close();
}, id);

await page.reload({ waitUntil: 'networkidle2' });
await page.waitForSelector('.sidebar', { timeout: 30000 });
const clicked = await page.evaluate(() => {
  const el = [...document.querySelectorAll('.nav-item')].find((x) => x.textContent?.includes('复习'));
  el?.click();
  return !!el;
});
check('进入复习页', clicked);
await page.waitForSelector('.review-card', { timeout: 15000 });
const first = await page.evaluate(() => ({
  word: document.querySelector('.review-word')?.textContent?.trim(),
  badges: [...document.querySelectorAll('.review-badges span')].map((x) => x.textContent?.trim()),
}));
check('旧卡显示 FSRS-6 / 待迁移', JSON.stringify(first.badges) === '["FSRS-6","待迁移"]', JSON.stringify(first));
await page.screenshot({ path: resolve(here, 'shots', 'fsrs-electron-review.png') });

await page.click('.reveal-btn');
await wait(250);
await page.click('.grade-good');
await wait(900);

const result = await page.evaluate(async (vocabId) => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const entry = await new Promise((res, rej) => {
    const r = db.transaction('vocab').objectStore('vocab').get(vocabId);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const logs = await new Promise((res, rej) => {
    const r = db.transaction('reviewLogs').objectStore('reviewLogs').getAll();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  db.close();
  return { entry, logCount: logs.filter((x) => x.vocabId === vocabId).length };
}, id);
check('评级后写入 FSRS 字段', result.entry?.fsrs?.version === 6 && result.entry?.fsrs?.state === 2, JSON.stringify(result.entry?.fsrs));
check('评级后写入复习日志', result.logCount === 1, String(result.logCount));
check('没有页面/控制台错误', errors.length === 0, errors.join(' | '));

if (failures.length) {
  console.error('FAILED: ' + failures.join(', '));
  await browser.disconnect();
  process.exit(1);
}
console.log('ALL CHECKS PASSED');
await browser.disconnect();
process.exit(0);
