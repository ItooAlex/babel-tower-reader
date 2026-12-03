import puppeteer from 'puppeteer-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const profile = resolve(here, 'tmp-pdf-removal-profile');
const fakePdf = resolve(here, 'tmp-fake.pdf');
const fakePdfWithTxtName = resolve(here, 'tmp-fake.txt');
rmSync(profile, { recursive: true, force: true });
writeFileSync(fakePdf, '%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
writeFileSync(fakePdfWithTxtName, '\uFEFF  \n%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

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

try {
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  await page.waitForSelector('.sidebar', { timeout: 20000 });

  // 模拟旧版本留在 IndexedDB 里的 PDF 书籍记录。
  await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('babel-reader');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise((res, rej) => {
      const tx = db.transaction('books', 'readwrite');
      tx.objectStore('books').put({
        id: 'legacy_pdf',
        title: '旧版 PDF 样本',
        author: '',
        format: 'pdf',
        size: 64,
        addedAt: Date.now(),
        language: 'en',
        chapterCount: 0,
        wordCount: 0,
        hue: 10,
      });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();
  });

  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 });
  await page.waitForSelector('.book-card', { timeout: 20000 });
  const cardText = await page.$eval('.book-card', (el) => el.textContent ?? '');
  if (!cardText.includes('PDF · 已停止支持')) throw new Error(`旧 PDF 卡片未标注停止支持：${cardText}`);
  console.log('PASS 旧 PDF 卡片保留并标注停止支持');

  await page.click('.book-card .book-cover-wrap');
  await page.waitForFunction(
    () => [...document.querySelectorAll('.toast')].some((el) => el.textContent?.includes('PDF 格式已不再支持')),
    { timeout: 10000 },
  );
  const opened = await page.$('.flow-scroll');
  if (opened) throw new Error('旧 PDF 仍然打开了阅读器');
  console.log('PASS 点击旧 PDF 被拦截，不进入阅读器');

  const [chooser] = await Promise.all([
    page.waitForFileChooser({ timeout: 15000 }),
    page.click('.head-actions .btn-primary'),
  ]);
  await chooser.accept([fakePdf, fakePdfWithTxtName]);
  await page.waitForFunction(
    () => document.querySelectorAll('.toast-error').length >= 2,
    { timeout: 15000 },
  );
  await wait(300);
  const realCards = await page.$$eval('.book-card', (els) => els.filter((el) => !el.textContent?.includes('旧版 PDF 样本')).length);
  if (realCards !== 0) throw new Error(`PDF 被误导入为 ${realCards} 本新书`);
  console.log('PASS 新 PDF（扩展名和 %PDF 魔数）均被拒绝，书架没有新增书籍');

  if (errors.length) throw new Error(errors.join('\n'));
  console.log('ALL PDF REMOVAL CHECKS PASSED');
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
  rmSync(fakePdf, { force: true });
  rmSync(fakePdfWithTxtName, { force: true });
}
