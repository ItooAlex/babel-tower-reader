import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const epubB64 = readFileSync(resolve(here, 'fixtures/sample.epub')).toString('base64');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const errors = [];
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: { width: 1440, height: 900 } });
const pages = await browser.pages();
const page = pages.find((p) => !p.url().startsWith('devtools://')) ?? pages[0];
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push('[console] ' + m.text().slice(0, 200)));

await page.evaluate(() => document.querySelector('.nav-item')?.click());
await wait(600);

// 拖拽导入（Electron 下"选择文件"会弹原生对话框，自动化走 drop 通道）
await page.evaluate(async (b64) => {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  const file = new File([arr], 'sample.epub', { type: 'application/epub+zip' });
  const dt = new DataTransfer();
  dt.items.add(file);
  const target = document.querySelector('.library') || document.body;
  target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
  target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
}, epubB64);

await page.waitForSelector('.book-card', { timeout: 40000 });
console.log('导入成功，书架卡片数:', await page.evaluate(() => document.querySelectorAll('.book-card').length));

// 配置假 AI
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('设置'))?.click());
await page.waitForSelector('.provider-grid');
await page.evaluate(() => [...document.querySelectorAll('.provider')].find((b) => b.textContent.includes('自定义'))?.click());
await wait(250);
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
await wait(600);
console.log('AI 配置写入完成');

// 打开书
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('书架'))?.click());
await page.waitForSelector('.book-card');
await page.click('.book-card .book-cover-wrap');
await page.waitForSelector('.flow-scroll', { timeout: 20000 });
await wait(5000);
const reader = await page.evaluate(() => ({
  pages: document.querySelectorAll('.flow').length,
  sentences: document.querySelectorAll('.sent').length,
  zh: document.querySelectorAll('.zh-sent').length,
  tocItems: document.querySelectorAll('.toc-item').length,
  firstZh: document.querySelector('.zh-sent')?.textContent ?? '',
}));
console.log('阅读器 →', JSON.stringify(reader));

// 双击查词
await page.evaluate(() => {
  const el = document.querySelector('.flow p .sent');
  const r = el.getClientRects()[0];
  el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: Math.round(r.left + 30), clientY: Math.round(r.top + r.height / 2) }));
});
await page.waitForSelector('.word-card', { timeout: 20000 });
await wait(1000);
console.log('词卡 →', (await page.evaluate(() => document.querySelector('.word-card')?.innerText))?.replace(/\n+/g, ' | ').slice(0, 160));
await page.evaluate(() => [...document.querySelectorAll('.word-card button')].find((b) => b.textContent.includes('生词'))?.click());
await wait(1000);
console.log('toast →', await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' / ')));

await page.screenshot({ path: resolve(here, 'shots/32-electron-ui.png') });
console.log('errors →', errors.length ? [...new Set(errors)].slice(0, 8).join('\n') : 'none');
await browser.disconnect();
