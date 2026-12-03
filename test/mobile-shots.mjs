import puppeteer from 'puppeteer-core';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const errors = [];
const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  defaultViewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  args: ['--no-sandbox'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:4173', { waitUntil: 'networkidle2' });
await page.waitForSelector('.sidebar');
await wait(600);
await page.screenshot({ path: resolve(here, 'shots/40-mobile-library.png') });

const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('.empty .btn-primary, .head-actions .btn-primary')]);
await chooser.accept([resolve(here, 'fixtures/sample.epub')]);
await page.waitForSelector('.book-card', { timeout: 40000 });
await wait(800);
await page.screenshot({ path: resolve(here, 'shots/40b-mobile-library-filled.png') });

await page.evaluate(() => document.querySelector('.book-card .book-cover-wrap')?.click());
await page.waitForSelector('.flow-scroll', { timeout: 20000 });
await wait(3500);
await page.screenshot({ path: resolve(here, 'shots/41-mobile-reader.png') });

const metrics = await page.evaluate(() => {
  const flow = document.querySelector('.flow-scroll');
  const flowEl = document.querySelector('.flow');
  return {
    cols: flowEl ? Math.round(flowEl.scrollWidth / Math.max(1, flowEl.clientWidth)) : 0,
    overflowX: document.documentElement.scrollWidth > window.innerWidth,
    bodyWidth: document.body.getBoundingClientRect().width,
    vw: window.innerWidth,
    zh: document.querySelectorAll('.zh-sent').length,
    fontSize: getComputedStyle(document.querySelector('.flow p') || document.body).fontSize,
  };
});
console.log('mobile reader →', JSON.stringify(metrics));

// 目录抽屉
await page.evaluate(() => document.querySelectorAll('.rt-left .icon-btn')[0]?.click());
await wait(600);
await page.screenshot({ path: resolve(here, 'shots/42-mobile-toc.png') });
await page.evaluate(() => document.querySelector('.toc-item')?.click());
await wait(1200);

// 生词本
await page.evaluate(() => document.querySelectorAll('.rt-left .icon-btn')[0]?.click());
await wait(400);
await page.evaluate(() => [...document.querySelectorAll('.rt-left .icon-btn')].pop()?.click());
await wait(700);
await page.evaluate(() => [...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('生词本'))?.click());
await wait(800);
await page.screenshot({ path: resolve(here, 'shots/43-mobile-vocab.png') });

console.log('errors →', errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none');
await browser.close();
