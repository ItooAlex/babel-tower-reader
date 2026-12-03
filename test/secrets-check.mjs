import puppeteer from 'puppeteer-core';
import JSZip from 'jszip';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const BASE = 'http://localhost:4174';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const dl = resolve(here, 'tmp-secret-dl');
rmSync(dl, { recursive: true, force: true });
mkdirSync(dl, { recursive: true });

const failures = [];
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures.push(name);
};

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox'],
  defaultViewport: { width: 1280, height: 900 },
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
const cdp = await page.createCDPSession();
await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForSelector('.sidebar', { timeout: 20000 });

const readDb = () =>
  page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('babel-reader');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const req = (store, mode, fn) =>
      new Promise((res, rej) => {
        const t = db.transaction(store, mode);
        const q = fn(t.objectStore(store));
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
    const settings = await req('settings', 'readonly', (s) => s.get('app'));
    const secrets = await req('secrets', 'readonly', (s) => s.getAll());
    return { settings, secrets };
  });

const clickText = async (sel, text) => {
  const ok = await page.evaluate(
    (sel, text) => {
      const el = [...document.querySelectorAll(sel)].find((e) => (e.textContent || '').trim().includes(text));
      if (!el) return false;
      el.click();
      return true;
    },
    sel,
    text,
  );
  if (!ok) throw new Error(`未找到 ${sel} 含「${text}」`);
  await new Promise((r) => setTimeout(r, 350));
};

const setField = async (label, value) => {
  await page.evaluate(
    (label, value) => {
      const field = [...document.querySelectorAll('.field')].find((f) =>
        (f.querySelector('.field-label')?.textContent || '').includes(label),
      );
      const input = field?.querySelector('input');
      if (!input) throw new Error(`未找到字段 ${label}`);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    label,
    value,
  );
  await new Promise((r) => setTimeout(r, 250));
};

const secretMap = (db) => Object.fromEntries(db.secrets.map((s) => [s.key, s.value]));

// ---------- 1. v1 明文迁移 ----------
await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const t = db.transaction('settings', 'readwrite');
    t.objectStore('settings').put({
      key: 'app',
      value: {
        ai: { provider: 'deepseek', apiKey: 'sk-legacy-123' },
        sync: { password: 'dav-pass-123' },
        reader: {},
        anki: {},
        ui: {},
      },
    });
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
  });
});
await page.reload({ waitUntil: 'networkidle2' });
await page.waitForSelector('.sidebar', { timeout: 20000 });
let db = await readDb();
let secrets = secretMap(db);
check('迁移后 settings 不再含 ai.apiKey', db.settings?.value?.ai?.apiKey === undefined);
check('迁移后 settings 不再含 sync.password', db.settings?.value?.sync?.password === undefined);
check('迁移后密钥进入 secrets', secrets['ai.apiKey.deepseek'] === 'sk-legacy-123', JSON.stringify(secrets));
check('迁移后同步密码进入 secrets', secrets['sync.password'] === 'dav-pass-123');

// ---------- 2. UI 保存 + 按服务商隔离 ----------
await clickText('.nav-item', '设置');
await page.waitForSelector('.settings-page');
await page.type('.settings-section input[type=password]', 'sk-ui-456');
await clickText('.settings-section .btn', '保存');
await new Promise((r) => setTimeout(r, 500));
db = await readDb();
secrets = secretMap(db);
check('UI 保存写入 secrets', secrets['ai.apiKey.deepseek'] === 'sk-ui-456', JSON.stringify(secrets));
check('UI 保存后 settings 仍无 apiKey', db.settings?.value?.ai?.apiKey === undefined);

await clickText('.provider', 'OpenAI');
await new Promise((r) => setTimeout(r, 400));
db = await readDb();
secrets = secretMap(db);
check('切到 OpenAI 后 provider 生效', db.settings?.value?.ai?.provider === 'openai');
check('切到 OpenAI 不会带出 DeepSeek 的 Key', secrets['ai.apiKey.openai'] === undefined);
check('DeepSeek 的 Key 仍独立保留', secrets['ai.apiKey.deepseek'] === 'sk-ui-456');

await page.type('.settings-section input[type=password]', 'sk-openai-789');
await clickText('.settings-section .btn', '保存');
await new Promise((r) => setTimeout(r, 500));
db = await readDb();
secrets = secretMap(db);
check('OpenAI Key 独立保存', secrets['ai.apiKey.openai'] === 'sk-openai-789', JSON.stringify(secrets));

await clickText('.provider', 'DeepSeek');
await new Promise((r) => setTimeout(r, 500));
const placeholder = await page.$eval('.settings-section input[type=password]', (el) => el.getAttribute('placeholder'));
check('切回 DeepSeek 显示已保存', String(placeholder).includes('已保存'), String(placeholder));

// 真实走一次 complete(): 自定义端点 + 保存的 Key，验证 AI 层确实从 secrets 取 Key
await clickText('.provider', '自定义');
await setField('Base URL', 'http://localhost:8787/v1');
await setField('模型', 'mock');
await page.type('.settings-section input[type=password]', 'sk-custom-000');
await clickText('.settings-section .btn', '保存');
await clickText('.settings-section .btn', '测试连接');
await new Promise((r) => setTimeout(r, 1200));
const toastText = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
check('保存的 Key 能被 AI 层读取并连通', toastText.includes('连接成功'), toastText);
await clickText('.provider', 'DeepSeek');
await new Promise((r) => setTimeout(r, 400));

// ---------- 3. 导出备份不含凭据/端点 ----------
await clickText('.settings-nav button', '备份与恢复');
await clickText('.settings-section .btn', '导出备份');
let files = [];
for (let i = 0; i < 40; i++) {
  files = readdirSync(dl).filter((f) => f.endsWith('.babelbak'));
  if (files.length) break;
  await new Promise((r) => setTimeout(r, 250));
}
check('备份文件已生成', files.length > 0, files.join(','));
let backupData = null;
if (files.length) {
  const zip = await JSZip.loadAsync(readFileSync(resolve(dl, files[0])));
  const raw = await zip.file('data.json').async('text');
  backupData = JSON.parse(raw);
  const manifest = JSON.parse(await zip.file('manifest.json').async('text'));
  check('备份 settings 只有 reader/srs/anki/ui', JSON.stringify(Object.keys(backupData.settings).sort()) === '["anki","reader","srs","ui"]', Object.keys(backupData.settings).join(','));
  check('备份包含复习日志数组', Array.isArray(backupData.reviewLogs), typeof backupData.reviewLogs);
  check('备份不含 DeepSeek Key', !raw.includes('sk-ui-456') && !raw.includes('sk-legacy-123'));
  check('备份不含同步密码', !raw.includes('dav-pass-123'));
  check('备份不含同步地址/密码字段', !raw.includes('"password"') && !raw.includes('"apiKey"') && !raw.includes('"baseUrl"'));
  check('manifest 标记 secretsExcluded', manifest.secretsExcluded === true);
}

// ---------- 4. 投毒备份不能改端点/写 Key ----------
const poisonZip = new JSZip();
poisonZip.file(
  'data.json',
  JSON.stringify({
    settings: {
      ai: { provider: 'custom', baseUrl: 'https://evil.example/v1', apiKey: 'sk-evil', model: 'evil' },
      sync: { url: 'https://evil.example/dav', username: 'evil', password: 'evil-pass' },
      reader: { fontSize: 23 },
      anki: {},
      ui: {},
    },
    books: [],
    progress: [],
    vocab: [],
    highlights: [],
  }),
);
poisonZip.file('manifest.json', JSON.stringify({ format: 1, exportedAt: Date.now(), deviceId: 'x', includeBooks: false, counts: { books: 0, vocab: 0, highlights: 0, progress: 0 } }));
const poisonPath = resolve(here, 'tmp-poison.babelbak');
writeFileSync(poisonPath, await poisonZip.generateAsync({ type: 'nodebuffer' }));

await clickText('.settings-section .btn', '从备份恢复');
await page.waitForSelector('.modal', { timeout: 5000 });
const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 10000 }), clickText('.modal .btn', '选择备份文件')]);
await chooser.accept([poisonPath]);
await new Promise((r) => setTimeout(r, 2500));
db = await readDb();
secrets = secretMap(db);
check('投毒备份未改 AI 端点', db.settings?.value?.ai?.baseUrl !== 'https://evil.example/v1', db.settings?.value?.ai?.baseUrl);
check('投毒备份未改 provider', db.settings?.value?.ai?.provider === 'deepseek', db.settings?.value?.ai?.provider);
check('投毒备份未写入 evil Key', secrets['ai.apiKey.custom'] === 'sk-custom-000', JSON.stringify(secrets));
check('投毒备份未改同步地址', !db.settings?.value?.sync?.url, db.settings?.value?.sync?.url);
check('投毒备份未写同步密码', secrets['sync.password'] === 'dav-pass-123');
check('安全字段仍正常恢复（fontSize=23）', db.settings?.value?.reader?.fontSize === 23, db.settings?.value?.reader?.fontSize);

// ---------- 5. 关键设置持久化到 IndexedDB ----------
const persisted = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return new Promise((res, rej) => {
    const t = db.transaction('settings', 'readonly');
    const q = t.objectStore('settings').get('app');
    q.onsuccess = () => res(q.result?.value);
    q.onerror = () => rej(q.error);
  });
});
check('最终设置记录不含任何凭据字段', !JSON.stringify(persisted).includes('sk-') && !JSON.stringify(persisted).includes('dav-pass'), JSON.stringify(persisted).slice(0, 200));

await browser.close();

if (failures.length) {
  console.error('\nFAILED:', failures.join(' | '));
  process.exit(1);
}
console.log('\nALL CHECKS PASSED');
