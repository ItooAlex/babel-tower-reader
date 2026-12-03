import puppeteer from 'puppeteer-core';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const shots = resolve(here, 'shots');
mkdirSync(shots, { recursive: true });
const epub = resolve(here, 'fixtures/sample.epub');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:4173';

const errors = [];
const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--window-size=1440,900', '--force-device-scale-factor=1'],
  defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('[console] ' + m.text());
});
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));

const shot = async (name) => {
  await new Promise((r) => setTimeout(r, 420));
  await page.screenshot({ path: resolve(shots, name + '.png') });
  console.log('shot', name);
};

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForSelector('.sidebar', { timeout: 20000 });
await shot('01-library-empty');

// 导入
const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 15000 }), page.click('.head-actions .btn-primary, .empty .btn-primary')]);
await chooser.accept([epub]);
await page.waitForSelector('.book-card', { timeout: 30000 });
await new Promise((r) => setTimeout(r, 800));
await shot('02-library');

// 打开阅读
await page.click('.book-card .book-cover-wrap');
await page.waitForSelector('.flow-scroll', { timeout: 30000 });
await new Promise((r) => setTimeout(r, 1200));
await shot('03-reader');

const pageInfo = await page.evaluate(() => {
  const el = document.querySelector('.flow-scroll');
  const flow = document.querySelector('.flow');
  return {
    pages: document.querySelector('.pg')?.textContent,
    scrollWidth: el?.scrollWidth,
    clientWidth: el?.clientWidth,
    flowHeight: flow?.getBoundingClientRect().height,
    blocks: document.querySelectorAll('.flow [data-bi]').length,
    firstPara: document.querySelector('.flow p')?.textContent?.slice(0, 60),
    cols: flow ? getComputedStyle(flow).columnCount : null,
  };
});
console.log('reader:', JSON.stringify(pageInfo));

// 翻页
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowRight');
await new Promise((r) => setTimeout(r, 900));
const p2 = await page.evaluate(() => ({ pg: document.querySelector('.pg')?.textContent, left: document.querySelector('.flow-scroll')?.scrollLeft }));
console.log('after 2 next:', JSON.stringify(p2));
await shot('04-reader-p3');

// 目录
await page.click('.rt-title');
await new Promise((r) => setTimeout(r, 500));
await shot('05-toc');
const tocCount = await page.$$eval('.toc-item', (els) => els.length);
console.log('toc items:', tocCount);
await page.keyboard.press('Escape');
await new Promise((r) => setTimeout(r, 300));

// 排版面板
await page.click('.rt-right .icon-btn[aria-label="排版"], .rt-right .icon-btn[title="排版"]').catch(() => {});
await new Promise((r) => setTimeout(r, 400));
await shot('06-typo').catch(() => {});
await page.keyboard.press('Escape');
await new Promise((r) => setTimeout(r, 300));

// 返回书架
await page.click('.rt-left .icon-btn');
await page.waitForSelector('.book-card', { timeout: 10000 });
await new Promise((r) => setTimeout(r, 600));
await shot('07-library-filled');

// 生词本 / 复习 / 摘录 / 设置
for (const [i, label] of ['生词本', '复习', '摘录', '设置'].entries()) {
  await page.evaluate((l) => {
    const btn = [...document.querySelectorAll('.nav-item')].find((b) => b.textContent?.includes(l));
    btn?.click();
  }, label);
  await new Promise((r) => setTimeout(r, 600));
  await shot(`0${8 + i}-${['vocab', 'review', 'notes', 'settings'][i]}`);
}

console.log('--- errors ---');
console.log(errors.length ? errors.join('\n') : 'none');
await browser.close();
