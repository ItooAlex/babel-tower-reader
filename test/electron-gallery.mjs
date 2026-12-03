import puppeteer from 'puppeteer-core';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: { width: 1440, height: 900 } });
const pages = await browser.pages();
const page = pages.find((p) => !p.url().startsWith('devtools://')) ?? pages[0];
const shot = async (n) => {
  await wait(450);
  await page.screenshot({ path: resolve(here, 'shots', n + '.png') });
  console.log('shot', n);
};
const clickText = (sel, text) =>
  page.evaluate(
    (sel, text) => [...document.querySelectorAll(sel)].find((b) => b.textContent.includes(text))?.click(),
    sel,
    text,
  );

await page.evaluate(() => document.querySelector('.rt-left .icon-btn')?.click());
await wait(900);
await clickText('.nav-item', '书架');
await wait(1000);
await shot('50-desktop-library');

await page.evaluate(() => document.querySelector('.book-card .book-cover-wrap')?.click());
await page.waitForSelector('.flow-scroll', { timeout: 20000 });
await wait(4500);
await shot('51-desktop-reader');

// 目录
await page.evaluate(() => document.querySelectorAll('.rt-right .icon-btn')[0]?.click());
await wait(800);
await shot('52-desktop-toc');
await page.evaluate(() => document.querySelector('.toc-item')?.click());
await wait(1600);

// 排版
await page.evaluate(() => document.querySelectorAll('.rt-right .icon-btn')[1]?.click());
await wait(800);
await shot('53-desktop-typo');
await page.keyboard.press('Escape');
await wait(500);

// AI 精读
await page.evaluate(() => {
  const el = document.querySelectorAll('.flow p .sent')[1];
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + 30, clientY: r.top + 6 }));
});
await wait(3200);
await shot('54-desktop-ai');
await page.evaluate(() => document.querySelector('.ai-head .icon-btn')?.click());
await wait(500);

// 返回书架
await page.evaluate(() => document.querySelector('.rt-left .icon-btn')?.click());
await wait(800);

// 生词本
await clickText('.nav-item', '生词本');
await wait(900);
await shot('55-desktop-vocab');

// Anki 弹窗
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('导出 Anki'))?.click());
await wait(1000);
await shot('56-desktop-anki');
await page.keyboard.press('Escape');
await wait(500);

// 设置
await clickText('.nav-item', '设置');
await wait(1000);
await shot('57-desktop-settings');

await browser.disconnect();
