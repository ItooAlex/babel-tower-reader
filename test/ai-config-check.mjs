import puppeteer from 'puppeteer-core';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const profile = resolve(here, 'tmp-ai-config-check');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:4173';
const errors = [];
const badResponses = [];
const checks = [];

function ok(name, pass, extra = '') {
  checks.push({ name, pass, extra });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  userDataDir: profile,
  args: ['--no-sandbox', '--window-size=1280,1000', '--force-device-scale-factor=1'],
  defaultViewport: { width: 1280, height: 1000 },
});
try {
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push('[console] ' + m.text());
  });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) badResponses.push(`${r.status()} ${r.url()}`);
  });

  const clickText = async (selector, text) => {
    const clicked = await page.evaluate(
      ({ selector, text }) => {
        const el = [...document.querySelectorAll(selector)].find((x) => (x.textContent || '').includes(text));
        if (!el) return false;
        el.click();
        return true;
      },
      { selector, text },
    );
    if (!clicked) throw new Error(`找不到 ${selector}：${text}`);
    await new Promise((r) => setTimeout(r, 250));
  };

  const setField = async (label, value) => {
    const found = await page.evaluate(
      ({ label, value }) => {
        const field = [...document.querySelectorAll('.field')].find((x) =>
          (x.querySelector('.field-label')?.textContent || '').includes(label),
        );
        const input = field?.querySelector('input, textarea');
        if (!input) return false;
        const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        setter?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      },
      { label, value },
    );
    if (!found) throw new Error(`找不到输入框：${label}`);
    await new Promise((r) => setTimeout(r, 120));
  };

  const getField = async (label) =>
    page.evaluate((label) => {
      const field = [...document.querySelectorAll('.field')].find((x) =>
        (x.querySelector('.field-label')?.textContent || '').includes(label),
      );
      return field?.querySelector('input, textarea')?.value ?? null;
    }, label);

  const clickFieldButton = async (label, text) => {
    const clicked = await page.evaluate(
      ({ label, text }) => {
        const field = [...document.querySelectorAll('.field')].find((x) =>
          (x.querySelector('.field-label')?.textContent || '').includes(label),
        );
        const button = [...(field?.querySelectorAll('button') ?? [])].find((x) =>
          (x.textContent || '').includes(text),
        );
        if (!button) return false;
        button.click();
        return true;
      },
      { label, text },
    );
    if (!clicked) throw new Error(`找不到 ${label} 的按钮：${text}`);
    await new Promise((r) => setTimeout(r, 100));
  };

  const readSettings = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('babel-reader');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('settings', 'readonly');
            const get = tx.objectStore('settings').get('app');
            get.onerror = () => reject(get.error);
            get.onsuccess = () => resolve(get.result?.value?.ai ?? null);
          };
        }),
    );

  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  await page.waitForSelector('.sidebar', { timeout: 20000 });

  // 模拟 v1.0.3 的旧设置：只有全局 baseUrl/model，没有 providerConfigs。
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('babel-reader');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('settings', 'readwrite');
          tx.objectStore('settings').put({
            key: 'app',
            value: {
              ai: {
                provider: 'custom',
                baseUrl: 'https://legacy.example/v1',
                model: 'legacy-model',
                temperature: 0.3,
                maxTokens: 2048,
                concurrency: 4,
              },
              reader: {},
              sync: {},
              anki: {},
              ui: {},
            },
          });
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('.sidebar', { timeout: 20000 });
  await clickText('.nav-item', '设置');
  await page.waitForSelector('.provider-grid', { timeout: 10000 });
  ok('旧设置升级后仍选中 custom', await page.$eval('.provider.is-active', (el) => (el.textContent || '').includes('自定义')));
  ok('旧设置的 Base URL 被迁移进当前 profile', (await getField('Base URL')) === 'https://legacy.example/v1');
  ok('旧设置的模型被迁移进当前 profile', (await getField('模型')) === 'legacy-model');

  await clickText('.provider', '自定义 OpenAI 兼容接口');
  await setField('Base URL', 'http://localhost:8787/v1');
  await setField('模型', 'mock-model');
  await setField('API Key', 'sk-config-check');
  await clickText('button', '保存');
  await new Promise((r) => setTimeout(r, 900));

  let ai = await readSettings();
  ok(
    'custom 配置写入 settings',
    ai?.baseUrl === 'http://localhost:8787/v1' && ai?.model === 'mock-model',
    JSON.stringify(ai),
  );
  ok(
    'custom 配置进入 providerConfigs',
    ai?.providerConfigs?.custom?.baseUrl === 'http://localhost:8787/v1' &&
      ai?.providerConfigs?.custom?.model === 'mock-model',
    JSON.stringify(ai?.providerConfigs),
  );

  await clickText('.provider', 'DeepSeek 深度求索');
  const deepseekUrl = await getField('Base URL');
  ok('切到 DeepSeek 使用它自己的默认值', deepseekUrl === 'https://api.deepseek.com/v1', String(deepseekUrl));

  await clickText('.provider', '自定义 OpenAI 兼容接口');
  ok('切回 custom 恢复 Base URL', (await getField('Base URL')) === 'http://localhost:8787/v1');
  ok('切回 custom 恢复模型', (await getField('模型')) === 'mock-model');

  // 重复点击当前服务商不能把已经填好的配置重置回空值。
  await clickText('.provider', '自定义 OpenAI 兼容接口');
  ok('重复点击当前服务商不重置 Base URL', (await getField('Base URL')) === 'http://localhost:8787/v1');
  ok('重复点击当前服务商不重置模型', (await getField('模型')) === 'mock-model');

  // 回归“只有 API Key 保存”：Base URL/模型还在 350ms 防抖里时，
  // 保存 Key 必须先把同屏配置刷盘，否则立刻关闭应用会丢配置。
  await setField('Base URL', 'http://localhost:8787/v1/flush');
  await setField('模型', 'flush-model');
  await setField('API Key', 'sk-flush-check');
  await clickFieldButton('API Key', '保存');
  await new Promise((r) => setTimeout(r, 120));
  ai = await readSettings();
  ok(
    '保存 Key 会立即刷盘 Base URL/模型',
    ai?.baseUrl === 'http://localhost:8787/v1/flush' && ai?.model === 'flush-model',
    JSON.stringify(ai),
  );

  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('.sidebar', { timeout: 20000 });
  await clickText('.nav-item', '设置');
  await page.waitForSelector('.provider-grid', { timeout: 10000 });
  ok('刷新后仍选中 custom', await page.$eval('.provider.is-active', (el) => (el.textContent || '').includes('自定义')));
  ok('刷新后 Base URL 仍存在', (await getField('Base URL')) === 'http://localhost:8787/v1/flush');
  ok('刷新后模型仍存在', (await getField('模型')) === 'flush-model');

  ok('没有页面/控制台错误', errors.length === 0, errors.join(' | '));
  ok('没有失败的网络请求', badResponses.length === 0, badResponses.join(' | '));
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

const failed = checks.filter((c) => !c.pass);
console.log(`\n${checks.length - failed.length}/${checks.length} 项通过`);
if (failed.length) process.exitCode = 1;
