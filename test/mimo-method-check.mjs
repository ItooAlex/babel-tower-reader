import puppeteer from 'puppeteer-core';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures.push(name);
};

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9223', defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((p) => p.url().includes('index.html')) ?? pages[0];
await page.waitForSelector('.sidebar', { timeout: 30000 });

// 1) 直接走 IPC：不传 url/headers，只带 provider/body。主进程应构建 POST。
const direct = await page.evaluate(async () => {
  await window.babel.secretSet('ai.apiKey.mimo', 'test-key');
  const res = await window.babel.aiRequest({
    provider: 'mimo',
    baseUrl: 'http://127.0.0.1:8788/v1',
    model: 'mimo-v2.6-flash',
    body: JSON.stringify({ model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: 'hi' }] }),
  });
  return res;
});
check('带 body 的 ai:request 不再被当成 GET', direct.status === 200, JSON.stringify(direct).slice(0, 200));

// 2) 走真实 UI：选择 Xiaomi MiMo，Base URL 指向 mock，测试连接。
await page.evaluate(async () => {
  await window.babel.secretSet('ai.apiKey.mimo', 'test-key');
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('babel-reader');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const rec = await new Promise((res, rej) => {
    const r = db.transaction('settings').objectStore('settings').get('app');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const value = rec?.value ?? {};
  value.ai = { ...(value.ai ?? {}), provider: 'mimo', baseUrl: 'http://127.0.0.1:8788/v1', model: 'mimo-v2.6-flash' };
  await new Promise((res, rej) => {
    const t = db.transaction('settings', 'readwrite');
    t.objectStore('settings').put({ key: 'app', value });
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
  });
  db.close();
});
await page.reload({ waitUntil: 'networkidle2' });
await page.waitForSelector('.sidebar', { timeout: 30000 });

const clickText = async (selector, text) => {
  const ok = await page.evaluate((sel, t) => {
    const el = [...document.querySelectorAll(sel)].find((x) => x.textContent?.includes(t));
    el?.click();
    return !!el;
  }, selector, text);
  if (!ok) throw new Error(`not found: ${selector} ${text}`);
  await wait(400);
};

await clickText('.nav-item', '设置');
const hasMimoProvider = await page.evaluate(() => [...document.querySelectorAll('.provider')].some((x) => x.textContent?.includes('Xiaomi MiMo')));
check('设置页出现 Xiaomi MiMo 服务商', hasMimoProvider);
await clickText('button', '测试连接');
const toast = await page
  .waitForFunction(
    () => {
      const t = [...document.querySelectorAll('.toast')].map((x) => x.textContent?.trim()).filter(Boolean);
      return t.find((x) => x.includes('连接成功') || x.includes('请求失败') || x.includes('API Key')) ?? null;
    },
    { timeout: 15000 },
  )
  .then((h) => h.jsonValue())
  .catch(() => null);
check('UI 测试连接走 POST 并成功', !!toast && toast.includes('连接成功'), String(toast));

const last = await fetch('http://127.0.0.1:8788/__last').then((r) => r.json());
check('mock 收到 POST', last.method === 'POST', JSON.stringify({ method: last.method }));
let payload = {};
try {
  payload = JSON.parse(last.body || '{}');
} catch {
  /* ignore */
}
check('MiMo 使用 max_completion_tokens', typeof payload.max_completion_tokens === 'number' && payload.max_tokens === undefined, JSON.stringify(payload).slice(0, 220));
check('MiMo 显式关闭 thinking', payload.thinking?.type === 'disabled', JSON.stringify(payload.thinking));

await browser.disconnect();
if (failures.length) {
  console.error('FAILURES:', failures.join(', '));
  process.exit(1);
}
