import puppeteer from 'puppeteer-core';

const failures = [];
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures.push(name);
};

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((p) => !p.url().startsWith('devtools://')) ?? pages[0];
await page.waitForSelector('.sidebar', { timeout: 30000 });

const bridge = await page.evaluate(() => ({
  isElectron: !!window.babel?.isElectron,
  secretGet: typeof window.babel?.secretGet,
  request: typeof window.babel?.request,
  secretHas: typeof window.babel?.secretHas,
  aiRequest: typeof window.babel?.aiRequest,
  syncRequest: typeof window.babel?.syncRequest,
}));
check('Electron bridge 可用', bridge.isElectron === true, JSON.stringify(bridge));
check('渲染进程没有 secretGet', bridge.secretGet === 'undefined');
check('渲染进程没有通用 request', bridge.request === 'undefined');
check('渲染进程有 secretHas / aiRequest / syncRequest', bridge.secretHas === 'function' && bridge.aiRequest === 'function' && bridge.syncRequest === 'function');

const saved = await page.evaluate(async () => {
  const ok = await window.babel.secretSet('ai.apiKey.custom', 'sk-electron-broker');
  return { ok, has: await window.babel.secretHas('ai.apiKey.custom') };
});
check('主进程 safeStorage 可写入', saved.ok === true && saved.has === true, JSON.stringify(saved));

const ai = await page.evaluate(async () => {
  const res = await window.babel.aiRequest({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:8787/v1',
    model: 'mock',
    timeoutMs: 15000,
    body: JSON.stringify({
      model: 'mock',
      messages: [{ role: 'user', content: 'translate: The old man sat by the window.' }],
    }),
  });
  return { status: res.status, text: (res.text || '').slice(0, 120) };
});
check('AI 请求由主进程完成（需要 8787 mock）', ai.status === 200 && ai.text.length > 0, JSON.stringify(ai));

const aiLog = await (await fetch('http://127.0.0.1:8787/__last')).json();
check('AI Key 只由主进程附加', aiLog?.authorization === 'Bearer sk-electron-broker', JSON.stringify(aiLog));

const traversal = await page.evaluate(async () => {
  await window.babel.secretSet('sync.password', 'dav-pass');
  const configured = await window.babel.syncConfigure({
    baseUrl: 'http://127.0.0.1:8789/dav',
    username: 'u',
    remoteDir: 'babel',
  });
  const bad = await window.babel.syncRequest({ path: '../evil', method: 'GET' });
  const encoded = await window.babel.syncRequest({ path: '%252e%252e/evil', method: 'GET' });
  const good = await window.babel.syncRequest({ path: 'state.json', method: 'GET', timeoutMs: 5000 });
  return { configured, bad, encoded, good };
});
check('WebDAV 配置可建立', traversal.configured === true, JSON.stringify(traversal));
check('WebDAV 拒绝 .. 路径', traversal.bad?.status === 0 && /\.\./.test(traversal.bad?.error || ''), JSON.stringify(traversal.bad));
check(
  'WebDAV 拒绝双重编码 .. 路径',
  traversal.encoded?.status === 0 && /\.\./.test(traversal.encoded?.error || ''),
  JSON.stringify(traversal.encoded),
);
check('WebDAV 正常请求可到达 mock', traversal.good?.status === 404, JSON.stringify(traversal.good));

const davLog = await (await fetch('http://127.0.0.1:8789/__last')).json();
check(
  'WebDAV Basic Auth 只由主进程附加',
  davLog?.authorization === `Basic ${Buffer.from('u:dav-pass').toString('base64')}`,
  JSON.stringify(davLog),
);

const redirect = await page.evaluate(async () => {
  return window.babel.aiRequest({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:8787/redirect',
    model: 'mock',
    timeoutMs: 5000,
    body: JSON.stringify({ model: 'mock', messages: [{ role: 'user', content: 'redirect test' }] }),
  });
});
check(
  '跨源重定向被取消',
  redirect?.status === 0 && /跨源重定向|Redirect was cancelled/i.test(redirect?.text || ''),
  JSON.stringify(redirect),
);
const stealLog = await (await fetch('http://127.0.0.1:8790/__steal')).json();
check('重定向目标没有收到凭据', !stealLog?.authorization, JSON.stringify(stealLog));

await page.screenshot({ path: 'test/shots/31-electron-broker.png' });
await browser.disconnect();
if (failures.length) {
  console.error('\nFAILED:', failures.join(' | '));
  process.exit(1);
}
console.log('\nALL ELECTRON BROKER CHECKS PASSED');
