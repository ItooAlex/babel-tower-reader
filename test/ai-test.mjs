import puppeteer from 'puppeteer-core';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, rmSync, readdirSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const shots = resolve(here, 'shots');
const dl = resolve(here, 'downloads');
mkdirSync(shots, { recursive: true });
rmSync(dl, { recursive: true, force: true });
mkdirSync(dl, { recursive: true });
const epub = resolve(here, 'fixtures/sample.epub');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const errors = [];
const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', defaultViewport: { width: 1440, height: 900 }, args: ['--no-sandbox'] });
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push('[' + m.type() + '] ' + m.text().slice(0, 300));
});
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
const shot = async (n) => {
  await new Promise((r) => setTimeout(r, 350));
  await page.screenshot({ path: resolve(shots, n + '.png') });
  console.log('shot', n);
};
const client = await page.createCDPSession();
await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, eventsEnabled: true });

await page.goto('http://localhost:4173', { waitUntil: 'networkidle2' });
await page.waitForSelector('.sidebar');
const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('.head-actions .btn-primary, .empty .btn-primary')]);
await chooser.accept([epub]);
await page.waitForSelector('.book-card', { timeout: 30000 });

// 配置假 AI
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('设置'))?.click());
await page.waitForSelector('.provider-grid');
await page.evaluate(() => [...document.querySelectorAll('.provider')].find((b) => b.textContent.includes('自定义'))?.click());
await new Promise((r) => setTimeout(r, 200));
const setv = async (i, v) =>
  page.evaluate(
    (i, v) => {
      const el = document.querySelectorAll('.form-grid input')[i];
      const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      s.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    i,
    v,
  );
await setv(0, 'sk-test');
await setv(1, 'http://localhost:8787/v1');
await setv(2, 'mock-model');
await new Promise((r) => setTimeout(r, 300));

// 打开书
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('书架'))?.click());
await page.waitForSelector('.book-card');
await page.click('.book-card .book-cover-wrap');
await page.waitForSelector('.flow-scroll');
await new Promise((r) => setTimeout(r, 3500));
console.log('bilingual spans', await page.evaluate(() => document.querySelectorAll('.zh-sent').length));
await shot('21-reader-bilingual');

// 双击查词（headless CDP 不产生 dblclick，直接派发同名事件验证处理链）
const pt = await page.evaluate(() => {
  const el = document.querySelector('.flow p .sent');
  const r = el.getClientRects()[0];
  const x = Math.round(r.left + 30);
  const y = Math.round(r.top + r.height / 2);
  el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }));
  return { x, y };
});
await page.waitForSelector('.word-card', { timeout: 20000 });
await new Promise((r) => setTimeout(r, 1200));
console.log('word card:', (await page.evaluate(() => document.querySelector('.word-card')?.innerText))?.replace(/\n+/g, ' | ').slice(0, 200));
await shot('22-word-card');

// 加入生词本
await page.evaluate(() => [...document.querySelectorAll('.word-card button')].find((b) => b.textContent.includes('生词'))?.click());
await new Promise((r) => setTimeout(r, 900));
console.log('toast after add:', await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' / ')));
await page.mouse.click(1200, 700); // 关闭单词卡
await new Promise((r) => setTimeout(r, 300));

// 句子分析
await page.evaluate(() => {
  const el = document.querySelectorAll('.flow p .sent')[2];
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + 40, clientY: r.top + 8 }));
});
await new Promise((r) => setTimeout(r, 2500));
console.log('ai panel open:', await page.evaluate(() => !!document.querySelector('.ai-panel')));
console.log('ai text:', (await page.evaluate(() => document.querySelector('.ai-panel')?.innerText))?.replace(/\n+/g, ' | ').slice(0, 220));
await shot('23-ai-panel');

// 切到语法 tab
await page.evaluate(() => [...document.querySelectorAll('.ai-tabs button')].find((b) => b.textContent.includes('语法'))?.click());
await new Promise((r) => setTimeout(r, 2200));
await shot('24-ai-grammar');
await page.evaluate(() => [...document.querySelectorAll('.ai-tabs button')].find((b) => b.textContent.includes('词汇'))?.click());
await new Promise((r) => setTimeout(r, 1800));
await shot('25-ai-vocab');

// 关闭面板，去生词本
await page.evaluate(() => document.querySelector('.ai-head .icon-btn')?.click());
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => document.querySelectorAll('.rt-left .icon-btn')[0]?.click());
await page.waitForSelector('.book-card', { timeout: 10000 });
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('生词本'))?.click());
await new Promise((r) => setTimeout(r, 900));
console.log('vocab rows', await page.evaluate(() => document.querySelectorAll('.vocab-item').length));
await shot('26-vocab-filled');

// Anki 导出
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('导出 Anki'))?.click());
await page.waitForSelector('.modal', { timeout: 10000 });
await new Promise((r) => setTimeout(r, 700));
await shot('27-anki-modal');
await page.evaluate(() => [...document.querySelectorAll('.preset')][2]?.click());
await new Promise((r) => setTimeout(r, 500));
await shot('28-anki-preset');
await page.evaluate(() => [...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.includes('.apkg'))?.click());
await new Promise((r) => setTimeout(r, 4000));
console.log('downloads:', readdirSync(dl));
console.log('toast:', await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' / ')));

console.log('--- errors ---');
console.log(errors.length ? [...new Set(errors)].join('\n') : 'none');
await browser.close();
