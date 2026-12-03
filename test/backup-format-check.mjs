import puppeteer from 'puppeteer-core';
import JSZip from 'jszip';
import { writeFileSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const profile = resolve(here, 'tmp-backup-profile');
const backup = resolve(here, 'tmp-format3.babelbak');
rmSync(profile, { recursive: true, force: true });

const zip = new JSZip();
zip.file('manifest.json', JSON.stringify({ format: 3, exportedAt: Date.now(), deviceId: 'future', includeBooks: false, secretsExcluded: true, counts: { books: 0, vocab: 0, highlights: 0, progress: 0 } }));
zip.file('data.json', JSON.stringify({ settings: { reader: { fontSize: 23 } }, books: [], progress: [], vocab: [], highlights: [] }));
writeFileSync(backup, await zip.generateAsync({ type: 'nodebuffer' }));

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
await clickText('.settings-nav button', '备份与恢复');
await clickText('button', '从备份恢复');
await wait(300);
const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 10000 }), clickText('button', '选择备份文件')]);
await chooser.accept([backup]);
await wait(1000);
const toast = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.textContent?.trim()).filter(Boolean));
const font = await page.evaluate(async () => {
  const open = () => new Promise((res, rej) => { const r = indexedDB.open('babel-reader'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const db = await open();
  const rec = await new Promise((res, rej) => { const r = db.transaction('settings').objectStore('settings').get('app'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  db.close();
  return rec?.value?.reader?.fontSize;
});
console.log('toast', JSON.stringify(toast));
console.log('fontSizeAfterRejectedImport', font);
await browser.close();
rmSync(profile, { recursive: true, force: true });
rmSync(backup, { force: true });
