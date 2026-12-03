// 验证带 FSRS 复习日志与 SRS 设置的备份能恢复，并让新目标记忆率立即生效。
import puppeteer from 'puppeteer-core';
import JSZip from 'jszip';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shots = resolve(here, 'shots');
mkdirSync(shots, { recursive: true });
const profile = resolve(here, 'tmp-backup-fsrs-profile');
rmSync(profile, { recursive: true, force: true });

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:4173';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures.push(name);
};

const now = Date.now();
const entry = {
  id: 'v_backup',
  lemma: 'restore',
  surface: 'restore',
  zh: '备份恢复',
  tags: [],
  createdAt: now - 86400000,
  updatedAt: now,
  due: now - 3600000,
  interval: 5,
  ease: 2.5,
  reps: 1,
  lapses: 0,
  fsrs: {
    stability: 5,
    difficulty: 5,
    state: 2,
    scheduleStatus: 'review',
    lastReviewAt: now - 5 * 86400000,
    scheduledDays: 5,
    learningStep: 0,
    version: 6,
  },
};
const log = {
  id: 'r_backup',
  vocabId: 'v_backup',
  lemma: 'restore',
  rating: 'good',
  state: 2,
  scheduledDays: 5,
  elapsedDays: 5,
  stability: 5,
  difficulty: 5,
  due: now - 3600000,
  reviewedAt: now - 5 * 86400000,
};
const zip = new JSZip();
zip.file(
  'manifest.json',
  JSON.stringify({
    format: 2,
    exportedAt: now,
    deviceId: 'test-device',
    includeBooks: false,
    secretsExcluded: true,
    counts: { books: 0, vocab: 1, highlights: 0, progress: 0, reviewLogs: 1 },
  }),
);
zip.file(
  'data.json',
  JSON.stringify({
    books: [],
    progress: [],
    vocab: [entry],
    reviewLogs: [log],
    highlights: [],
    settings: {
      reader: {},
      srs: { desiredRetention: 0.95, maximumInterval: 1000, reviewLimit: 30, newLimit: 5 },
      anki: {},
      ui: {},
    },
  }),
);
const backupPath = resolve(here, 'tmp-fsrs-backup.babelbak');
writeFileSync(backupPath, await zip.generateAsync({ type: 'nodebuffer' }));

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
await clickText('.nav-item', '设置');
await page.waitForSelector('.settings-page', { timeout: 10000 });
await clickText('.settings-nav button', '备份与恢复');
await clickText('.settings-section .btn', '从备份恢复');
await page.waitForSelector('.modal', { timeout: 5000 });
const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 10000 }), clickText('.modal .btn', '选择备份文件')]);
await chooser.accept([backupPath]);
await wait(2500);
await clickText('.settings-nav button', '生词复习');
await wait(500);

const result = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const get = (store, key) => new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const getAll = (store) => new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const settings = await get('settings', 'app');
  const vocab = await get('vocab', 'v_backup');
  const logs = await getAll('reviewLogs');
  db.close();
  return {
    srs: settings?.value?.srs,
    entry: vocab,
    logCount: logs.filter((x) => x.id === 'r_backup').length,
    pageText: document.body.innerText,
  };
});

check('恢复后 srs 设置来自备份', result.srs?.desiredRetention === 0.95 && result.srs?.maximumInterval === 1000, JSON.stringify(result.srs));
check('恢复后词条保留 FSRS 状态', result.entry?.fsrs?.version === 6 && result.entry?.fsrs?.stability === 5, JSON.stringify(result.entry?.fsrs));
check('恢复后复习日志落库', result.logCount === 1, String(result.logCount));
check('设置页显示新目标记忆率', result.pageText.includes('95%'), '');
check('恢复日志包含复习日志数量', result.pageText.includes('1 条复习日志'), '');
check('没有页面/控制台错误', errors.length === 0, errors.join(' | '));
await page.screenshot({ path: resolve(shots, 'fsrs-backup-restore.png') });

// 目标记忆率变化后，复习按钮上的四档间隔应立刻跟着变。
const readLabels = async () => {
  await clickText('.nav-item', '复习');
  await page.waitForSelector('.review-card', { timeout: 10000 });
  await page.click('.reveal-btn');
  await wait(250);
  return page.$$eval('.grade-row .grade', (els) => els.map((x) => x.textContent?.trim()));
};
const labels95 = await readLabels();
await clickText('.nav-item', '设置');
await page.waitForSelector('.settings-page', { timeout: 10000 });
await clickText('.settings-nav button', '生词复习');
await page.$eval('.settings-section input[type=range]', (el) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(el, '90');
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
});
await wait(1000);
const labels90 = await readLabels();
check('目标记忆率改动立即影响四档间隔', JSON.stringify(labels95) !== JSON.stringify(labels90), `${JSON.stringify(labels95)} -> ${JSON.stringify(labels90)}`);

if (failures.length) {
  console.error('FAILED: ' + failures.join(', '));
  await browser.close();
  process.exit(1);
}
console.log('ALL CHECKS PASSED');
await browser.close();
