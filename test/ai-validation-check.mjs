import puppeteer from 'puppeteer-core';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const profile = resolve(here, 'tmp-ai-validation-check');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:4173';
const errors = [];
const aiRequests = [];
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
  page.on('request', (r) => {
    if (/\/(chat\/completions|messages)(\?|$)/.test(r.url())) aiRequests.push(r.url());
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
    await new Promise((r) => setTimeout(r, 100));
  };

  const toastText = () =>
    page.evaluate(() => [...document.querySelectorAll('.toast-error')].map((x) => x.textContent || '').pop() ?? '');

  const testAndExpect = async (expected) => {
    await clickText('button', '测试连接');
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const text = await toastText();
      if (text.includes(expected)) return text;
      await new Promise((r) => setTimeout(r, 100));
    }
    return await toastText();
  };

  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  await page.waitForSelector('.sidebar', { timeout: 20000 });
  await clickText('.nav-item', '设置');
  await page.waitForSelector('.provider-grid', { timeout: 10000 });
  await clickText('.provider', '自定义 OpenAI 兼容接口');
  await setField('模型', 'mock-model');
  await setField('API Key', 'sk-validation');

  await setField('Base URL', '');
  const emptyBase = await testAndExpect('请填写 Base URL');
  ok('空 Base URL 给出明确错误', emptyBase.includes('请填写 Base URL'), emptyBase);

  await setField('Base URL', 'http://localhost:8787/v1/chat/completions');
  const fullEndpoint = await testAndExpect('Base URL 只填到 /v1');
  ok('误填完整端点给出明确错误', fullEndpoint.includes('Base URL 只填到 /v1'), fullEndpoint);

  await setField('Base URL', 'http://localhost:8787/v1');
  await setField('模型', '');
  const emptyModel = await testAndExpect('请填写模型名称');
  ok('空模型给出明确错误', emptyModel.includes('请填写模型名称'), emptyModel);

  ok('验证失败时没有发起网络请求', aiRequests.length === 0, aiRequests.join(' | '));
  ok('没有页面/控制台错误', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

const failed = checks.filter((c) => !c.pass);
console.log(`\n${checks.length - failed.length}/${checks.length} 项通过`);
if (failed.length) process.exitCode = 1;
