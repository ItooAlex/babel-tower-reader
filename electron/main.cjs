const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  Menu,
  nativeTheme,
  safeStorage,
  net,
  session,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { StringDecoder } = require('node:string_decoder');
const { providerById } = require('./providers.cjs');

const isDev = !!process.env.VITE_DEV_SERVER_URL;
let mainWindow = null;

// 测试/隔离配置：在 ready 之前切换 userData，避免读写真实用户数据。
if (process.env.BABEL_PROFILE) {
  app.setPath('userData', path.resolve(process.env.BABEL_PROFILE));
}

const MAX_AI_RESPONSE_BYTES = 16 * 1024 * 1024;
const MAX_SYNC_RESPONSE_BYTES = 256 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const SYNC_METHODS = new Set(['PROPFIND', 'GET', 'PUT', 'MKCOL', 'DELETE', 'HEAD']);

function userDataFile(name) {
  return path.join(app.getPath('userData'), name);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
}

/* ------------------------------------------------------------ 文件能力边界 */
// 渲染进程只能访问用户通过系统目录选择器明确授权过的目录。
const allowedFolders = new Set();
let allowedFoldersLoaded = false;

function allowedFoldersFile() {
  return userDataFile('allowed-folders.json');
}

function loadAllowedFolders() {
  if (allowedFoldersLoaded) return;
  allowedFoldersLoaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(allowedFoldersFile(), 'utf8'));
    if (Array.isArray(raw)) {
      for (const p of raw) {
        if (typeof p === 'string' && p.trim()) allowedFolders.add(path.resolve(p));
      }
    }
  } catch {
    /* 首次运行或文件损坏时从空授权列表开始 */
  }
}

function persistAllowedFolders() {
  try {
    writeJson(allowedFoldersFile(), [...allowedFolders]);
  } catch {
    /* 授权失败不应影响本次选择；下次重新选择即可 */
  }
}

function allowFolder(p) {
  loadAllowedFolders();
  const abs = path.resolve(p);
  allowedFolders.add(abs);
  persistAllowedFolders();
  return abs;
}

function withinRoot(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function isAllowedPath(p) {
  loadAllowedFolders();
  const abs = path.resolve(String(p || ''));
  const cmpAbs = process.platform === 'win32' ? abs.toLowerCase() : abs;
  for (const root of allowedFolders) {
    const cmpRoot = process.platform === 'win32' ? root.toLowerCase() : root;
    if (withinRoot(cmpRoot, cmpAbs)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ 安全存储 */

const SECRET_KEY_RE = /^(ai\.apiKey\.[A-Za-z0-9_-]+|sync\.password)$/;

function isSecretKey(key) {
  return typeof key === 'string' && SECRET_KEY_RE.test(key);
}

function secretFile() {
  return userDataFile('secrets.json');
}

function readSecrets() {
  try {
    return JSON.parse(fs.readFileSync(secretFile(), 'utf8'));
  } catch {
    return {};
  }
}

function readSecretValue(key) {
  if (!isSecretKey(key)) return '';
  const rec = readSecrets()[key];
  if (!rec || typeof rec.v !== 'string') return '';
  try {
    return rec.enc ? safeStorage.decryptString(Buffer.from(rec.v, 'base64')) : rec.v;
  } catch {
    return '';
  }
}

function writeSecretValue(key, value) {
  // Electron 下不再接受明文落盘。safeStorage 不可用时宁可保存失败，也不静默降级。
  if (!isSecretKey(key) || !safeStorage.isEncryptionAvailable()) return false;
  const all = readSecrets();
  if (!value) delete all[key];
  else all[key] = { enc: true, v: safeStorage.encryptString(value).toString('base64') };
  try {
    writeJson(secretFile(), all);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------- 主机/路径安全工具 */

function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  if (host.endsWith('.local')) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  return false;
}

function normalizeRemoteUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || ''));
  } catch {
    throw new Error('地址格式不正确');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('只允许 HTTP(S) 地址');
  }
  if (url.username || url.password) throw new Error('地址不能包含用户名或密码');
  if (url.search || url.hash) throw new Error('地址不能包含查询参数或锚点');
  if (url.protocol === 'http:' && !isPrivateHost(url.hostname)) {
    throw new Error('公网 HTTP 地址不安全；请使用 HTTPS，或改为本机/局域网地址');
  }
  return url;
}

function safeRelativePath(raw) {
  const value = String(raw ?? '');
  if (value.includes('\0') || value.includes('\\')) throw new Error('路径包含非法字符');
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value)) throw new Error('只允许相对路径');
  const segments = value.split('/').filter((s) => s && s !== '.');
  for (const segment of segments) {
    let decoded = segment;
    // 最多解三层，拦住 %252e%252e 这类双重编码的目录穿越。
    for (let round = 0; round < 3; round += 1) {
      try {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      } catch {
        throw new Error('路径编码不合法');
      }
    }
    if (decoded === '..' || decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) {
      throw new Error('路径不能包含 ..');
    }
  }
  return segments.join('/');
}

function encodePathSegments(value) {
  return String(value)
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function joinUrl(base, ...parts) {
  let url = String(base || '').replace(/\/+$/, '');
  for (const part of parts) {
    const encoded = encodePathSegments(part);
    if (encoded) url += '/' + encoded;
  }
  return url;
}

function basicAuthHeader(username, password) {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

/* ------------------------------------------------------------ 主机批准记录 */

let approvalsLoaded = false;
let endpointApprovals = {};
const approvedRequestOrigins = new Set();

function rememberApprovedOrigin(input) {
  try {
    approvedRequestOrigins.add(new URL(String(input)).origin);
  } catch {
    /* 非法地址不进入允许集合 */
  }
}

function isApprovedRequestOrigin(url) {
  return Boolean(url && approvedRequestOrigins.has(url.origin));
}

function approvalsFile() {
  return userDataFile('endpoint-approvals.json');
}

function loadApprovals() {
  if (approvalsLoaded) return;
  approvalsLoaded = true;
  const raw = readJson(approvalsFile(), {});
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) endpointApprovals = raw;
}

function persistApprovals() {
  try {
    writeJson(approvalsFile(), endpointApprovals);
  } catch {
    /* 本轮仍可使用内存中的批准；下次重新确认 */
  }
}

async function confirmHost(kind, url) {
  if (!mainWindow) throw new Error('窗口尚未就绪');
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['允许', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    message: `允许${kind}访问 ${url.host}？`,
    detail: `地址：${url.origin}\n\n只有在你信任这个地址时才继续。此确认会按主机保存，之后同一主机不再询问。`,
  });
  return result.response === 0;
}

async function approveAiHost(providerId, url) {
  const provider = providerById(providerId);
  if (!provider) throw new Error('未知的 AI 服务商');
  if (isPrivateHost(url.hostname)) {
    rememberApprovedOrigin(url);
    return;
  }
  const defaultHost = provider.baseUrl ? new URL(provider.baseUrl).host : '';
  if (url.host === defaultHost) {
    rememberApprovedOrigin(url);
    return;
  }
  loadApprovals();
  if (endpointApprovals[providerId]?.host === url.host) {
    rememberApprovedOrigin(url);
    return;
  }
  if (!(await confirmHost(' AI 请求', url))) throw new Error('已取消：未授权新的 AI 服务地址');
  endpointApprovals[providerId] = { host: url.host, baseUrl: url.toString() };
  persistApprovals();
  rememberApprovedOrigin(url);
}

let syncConfigCache;
function syncConfigFile() {
  return userDataFile('sync-config.json');
}

function loadSyncConfig() {
  if (syncConfigCache !== undefined) return syncConfigCache;
  const raw = readJson(syncConfigFile(), null);
  syncConfigCache = raw && typeof raw === 'object' ? raw : null;
  if (syncConfigCache?.baseUrl) rememberApprovedOrigin(syncConfigCache.baseUrl);
  return syncConfigCache;
}

async function saveSyncConfig(input) {
  const url = normalizeRemoteUrl(input?.baseUrl);
  const username = String(input?.username ?? '').slice(0, 256);
  const remoteDir = safeRelativePath(input?.remoteDir ?? '');
  const existing = loadSyncConfig();
  if (!isPrivateHost(url.hostname) && (!existing || new URL(existing.baseUrl).host !== url.host)) {
    if (!(await confirmHost('同步请求', url))) return false;
  }
  rememberApprovedOrigin(url);
  const next = {
    baseUrl: url.toString().replace(/\/+$/, ''),
    username,
    remoteDir,
  };
  writeJson(syncConfigFile(), next);
  syncConfigCache = next;
  return true;
}

/* ---------------------------------------------------------------- HTTP 请求 */

function doRequest(opts, onData, onRequest) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let currentReq = null;
    const maxBytes = Number(opts?.maxBytes) > 0 ? Number(opts.maxBytes) : MAX_AI_RESPONSE_BYTES;
    const maxRedirects = Number.isInteger(opts?.maxRedirects) ? opts.maxRedirects : MAX_REDIRECTS;
    const body = opts?.bodyBase64
      ? Buffer.from(String(opts.bodyBase64), 'base64')
      : typeof opts?.body === 'string' && opts.body.length
        ? Buffer.from(opts.body, 'utf8')
        : null;
    const method = String(opts?.method || (body ? 'POST' : 'GET')).toUpperCase();

    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      timer = null;
      currentReq = null;
      resolve(value);
    };

    const attempt = (rawUrl, redirectsLeft) => {
      if (settled) return;
      let url;
      try {
        url = new URL(String(rawUrl || ''));
      } catch {
        finish({ status: 0, text: '', error: 'invalid url' });
        return;
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        finish({ status: 0, text: '', error: 'unsupported url scheme' });
        return;
      }
      if (!isApprovedRequestOrigin(url)) {
        finish({ status: 0, text: '', error: 'request origin not approved' });
        return;
      }

      let req;
      try {
        // 该 URL 来自用户显式配置，并经过 origin allowlist 与同源重定向校验；本地客户端不存在服务端 SSRF 边界。
        // lgtm[js/request-forgery]
        req = net.request({
          method,
          url: url.toString(),
          // 不自动跟随：跨源重定向可能把 Authorization 带到攻击者主机。
          redirect: 'manual',
        });
      } catch (error) {
        finish({ status: 0, text: '', error: String(error?.message || error) });
        return;
      }
      currentReq = req;
      try {
        onRequest?.(req);
      } catch {
        /* 调用方回调异常不能破坏请求 */
      }

      const headers = opts?.headers && typeof opts.headers === 'object' ? opts.headers : {};
      for (const [key, value] of Object.entries(headers)) {
        try {
          if (value !== undefined && value !== null) req.setHeader(key, String(value));
        } catch {
          /* 非法头忽略 */
        }
      }

      if (opts?.timeoutMs) {
        timer = setTimeout(() => {
          try {
            req.abort();
          } catch {
            /* ignore */
          }
          finish({ status: 0, text: '', error: 'timeout' });
        }, Number(opts.timeoutMs));
      }

      req.on('response', (res) => {
        const status = Number(res.statusCode) || 0;
        const location = res.headers?.location;
        if (status >= 300 && status < 400 && location && redirectsLeft > 0) {
          let next;
          try {
            next = new URL(String(location), url);
          } catch {
            res.resume();
            finish({ status, text: '', error: 'invalid redirect' });
            return;
          }
          res.resume();
          if (next.origin !== url.origin) {
            finish({ status, text: '', error: 'cross-origin redirect blocked' });
            return;
          }
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          attempt(next.toString(), redirectsLeft - 1);
          return;
        }

        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > maxBytes) {
            try {
              req.abort();
            } catch {
              /* ignore */
            }
            finish({ status: 0, text: '', error: 'response too large' });
            return;
          }
          chunks.push(chunk);
          if (onData) {
            try {
              onData(chunk);
            } catch {
              /* ignore */
            }
          }
        });
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString(opts?.responseType === 'base64' ? 'base64' : 'utf8');
          finish({ status, text, headers: res.headers });
        });
        res.on('error', (error) => finish({ status: 0, text: '', error: String(error?.message || error) }));
      });

      req.on('error', (error) => finish({ status: 0, text: '', error: String(error?.message || error) }));
      try {
        if (body) req.write(body);
        req.end();
      } catch (error) {
        finish({ status: 0, text: '', error: String(error?.message || error) });
      }
    };

    attempt(opts?.url, maxRedirects);
  });
}

/* --------------------------------------------------------------- AI broker */

function buildAiRequest(providerId, baseUrl, model, key, stream) {
  const provider = providerById(providerId);
  if (!provider) throw new Error('未知的 AI 服务商');
  const base = String(baseUrl || provider.baseUrl).replace(/\/+$/, '');
  if (!base) throw new Error('请填写 Base URL');
  const headers = { 'content-type': 'application/json' };
  let url;

  if (provider.kind === 'anthropic') {
    url = `${base}/messages`;
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  } else if (provider.kind === 'gemini') {
    if (!model) throw new Error('请填写模型名称');
    const action = stream ? 'streamGenerateContent?alt=sse&key=' : 'generateContent?key=';
    url = `${base}/models/${encodeURIComponent(model)}:${action}${encodeURIComponent(key)}`;
  } else {
    url = `${base}/chat/completions`;
    if (key) headers.authorization = `Bearer ${key}`;
  }
  return { url, headers };
}

function readAiOptions(opts) {
  const providerId = String(opts?.provider || '');
  const provider = providerById(providerId);
  if (!provider) throw new Error('未知的 AI 服务商');
  const baseUrl = normalizeRemoteUrl(opts?.baseUrl || provider.baseUrl);
  const body = typeof opts?.body === 'string' ? opts.body : '';
  if (!body) throw new Error('AI 请求体为空');
  if (body.length > 4 * 1024 * 1024) throw new Error('AI 请求体过大');
  const model = String(opts?.model || '').slice(0, 200);
  const key = provider.id === 'ollama' ? '' : readSecretValue(`ai.apiKey.${provider.id}`);
  if (provider.id !== 'ollama' && !key) throw new Error('尚未配置 API Key，请到「设置 → AI 服务」中填写。');
  return { provider, baseUrl, body, model, key };
}

async function prepareAiRequest(opts, stream) {
  const info = readAiOptions(opts);
  await approveAiHost(info.provider.id, info.baseUrl);
  const built = buildAiRequest(info.provider.id, info.baseUrl.toString(), info.model, info.key, stream);
  return { ...info, ...built };
}

ipcMain.handle('ai:request', async (_e, opts) => {
  try {
    const req = await prepareAiRequest(opts, false);
    const res = await doRequest({
      url: req.url,
      method: 'POST',
      headers: req.headers,
      body: req.body,
      responseType: 'text',
      timeoutMs: Number(opts?.timeoutMs) || 120000,
      maxBytes: MAX_AI_RESPONSE_BYTES,
    });
    return { status: res.status, text: res.text || res.error || '' };
  } catch (error) {
    return { status: 0, text: String(error?.message || error) };
  }
});

const streams = new Map();

ipcMain.handle('ai:stream:start', async (e, opts) => {
  const id = String(opts?.id || '');
  if (!id) return false;
  const controller = { aborted: false, req: null };
  streams.set(id, controller);
  const send = (payload) => {
    if (!e.sender.isDestroyed()) e.sender.send('ai:event', payload);
  };

  try {
    const req = await prepareAiRequest(opts, true);
    if (controller.aborted) return true;
    const decoder = new StringDecoder('utf8');
    doRequest(
      {
        url: req.url,
        method: 'POST',
        headers: req.headers,
        body: req.body,
        timeoutMs: Number(opts?.timeoutMs) || 120000,
        maxBytes: MAX_AI_RESPONSE_BYTES,
      },
      (chunk) => {
        if (controller.aborted) return;
        const text = decoder.write(chunk);
        if (text) send({ id, type: 'chunk', text });
      },
      (request) => {
        controller.req = request;
        if (controller.aborted) {
          try {
            request.abort();
          } catch {
            /* ignore */
          }
        }
      },
    ).then((res) => {
      if (controller.aborted) return;
      const tail = decoder.end();
      if (tail) send({ id, type: 'chunk', text: tail });
      if (res.status >= 400 || res.error) {
        send({ id, type: 'error', status: res.status, message: res.error || res.text?.slice(0, 400) || `HTTP ${res.status}` });
      } else {
        send({ id, type: 'done', status: res.status });
      }
      streams.delete(id);
    }).catch((error) => {
      if (!controller.aborted) send({ id, type: 'error', status: 0, message: String(error?.message || error) });
      streams.delete(id);
    });
  } catch (error) {
    send({ id, type: 'error', status: 0, message: String(error?.message || error) });
    streams.delete(id);
  }
  return true;
});

ipcMain.handle('ai:abort', (_e, id) => {
  const controller = streams.get(String(id || ''));
  if (!controller) return true;
  controller.aborted = true;
  try {
    controller.req?.abort();
  } catch {
    /* ignore */
  }
  streams.delete(String(id || ''));
  return true;
});

/* -------------------------------------------------------------- WebDAV broker */

ipcMain.handle('sync:configure', async (_e, input) => {
  try {
    return await saveSyncConfig(input);
  } catch {
    return false;
  }
});

ipcMain.handle('sync:request', async (_e, input) => {
  try {
    const cfg = loadSyncConfig();
    if (!cfg) return { status: 0, text: '', error: '同步尚未配置' };
    const method = String(input?.method || 'GET').toUpperCase();
    if (!SYNC_METHODS.has(method)) return { status: 0, text: '', error: '不支持的同步方法' };
    const rel = safeRelativePath(input?.path);
    const url = joinUrl(cfg.baseUrl, cfg.remoteDir, rel);
    const headers = input?.headers && typeof input.headers === 'object' ? { ...input.headers } : {};
    for (const key of Object.keys(headers)) {
      if (/^(authorization|host|content-length)$/i.test(key)) delete headers[key];
    }
    headers.Authorization = basicAuthHeader(cfg.username, readSecretValue('sync.password'));
    const res = await doRequest({
      url,
      method,
      headers,
      body: typeof input?.body === 'string' ? input.body : undefined,
      bodyBase64: typeof input?.bodyBase64 === 'string' ? input.bodyBase64 : undefined,
      responseType: input?.responseType === 'base64' ? 'base64' : 'text',
      timeoutMs: Number(input?.timeoutMs) || 60000,
      maxBytes: MAX_SYNC_RESPONSE_BYTES,
    });
    return { status: res.status, text: res.text, headers: res.headers, error: res.error };
  } catch (error) {
    return { status: 0, text: '', error: String(error?.message || error) };
  }
});

/* -------------------------------------------------------------- 文件系统 */

ipcMain.handle('app:openFiles', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '电子书', extensions: ['epub', 'txt', 'md', 'markdown', 'html', 'htm', 'xhtml', 'fb2'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (res.canceled) return [];
  return Promise.all(
    res.filePaths.map(async (p) => {
      const buf = await fsp.readFile(p);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      return { name: path.basename(p), data: ab };
    }),
  );
});

ipcMain.handle('app:saveFile', async (_e, { defaultName, filters, data, encoding }) => {
  const res = await dialog.showSaveDialog(mainWindow, { defaultPath: defaultName, filters });
  if (res.canceled || !res.filePath) return null;
  if (typeof data === 'string') {
    await fsp.writeFile(res.filePath, data, encoding === 'base64' ? 'base64' : 'utf8');
  } else {
    await fsp.writeFile(res.filePath, Buffer.from(data));
  }
  return res.filePath;
});

ipcMain.handle('app:writeFileTo', async (_e, p, data, encoding) => {
  try {
    const abs = path.resolve(String(p || ''));
    if (!isAllowedPath(abs)) return false;
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    if (typeof data === 'string') await fsp.writeFile(abs, data, encoding === 'base64' ? 'base64' : 'utf8');
    else await fsp.writeFile(abs, Buffer.from(data));
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('app:readFileFrom', async (_e, p) => {
  try {
    const abs = path.resolve(String(p || ''));
    if (!isAllowedPath(abs)) return null;
    const buf = await fsp.readFile(abs);
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  } catch {
    return null;
  }
});

ipcMain.handle('app:pickFolder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled || !res.filePaths[0]) return null;
  return allowFolder(res.filePaths[0]);
});

ipcMain.handle('app:listDir', async (_e, p) => {
  try {
    const abs = path.resolve(String(p || ''));
    if (!isAllowedPath(abs)) return [];
    const items = await fsp.readdir(abs, { withFileTypes: true });
    const out = [];
    for (const it of items) {
      const full = path.join(abs, it.name);
      let size = 0;
      try {
        size = (await fsp.stat(full)).size;
      } catch {
        /* ignore */
      }
      out.push({ name: it.name, path: full, isDir: it.isDirectory(), size });
    }
    return out;
  } catch {
    return [];
  }
});

/* ------------------------------------------------------------------ 其他 */

ipcMain.handle('secret:set', (_e, key, value) => {
  if (typeof value !== 'string') return false;
  return writeSecretValue(key, value);
});

ipcMain.handle('secret:has', (_e, key) => {
  if (!isSecretKey(key)) return false;
  return readSecretValue(key).length > 0;
});

ipcMain.handle('app:openExternal', (_e, url) => {
  if (/^https?:/.test(String(url || ''))) return shell.openExternal(String(url));
  return null;
});

ipcMain.handle('app:setTheme', (_e, dark) => {
  nativeTheme.themeSource = dark ? 'dark' : 'light';
  if (mainWindow) mainWindow.setBackgroundColor(dark ? '#12100E' : '#F6F1E7');
  return true;
});

ipcMain.handle('app:toggleFullscreen', () => {
  if (!mainWindow) return false;
  mainWindow.setFullScreen(!mainWindow.isFullScreen());
  return mainWindow.isFullScreen();
});

/* -------------------------------------------------------------------- 窗口 */

function installSessionGuards() {
  const defaultSession = session.defaultSession;
  defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  defaultSession.setPermissionCheckHandler(() => false);

  const csp = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? ' http://localhost:5173 ws://localhost:5173' : ''}`,
    "media-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'self' data: blob:",
  ].join('; ');

  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...(details.responseHeaders || {}) };
    responseHeaders['Content-Security-Policy'] = [csp];
    callback({ responseHeaders });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#F6F1E7',
    show: false,
    autoHideMenuBar: true,
    title: '巴别塔阅读',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
    },
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (e, url) => {
    const current = mainWindow.webContents.getURL();
    if (url === current) return;
    // 只允许应用自身的页面；外部链接交给系统浏览器，file:// 一律拒绝。
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });

  mainWindow.webContents.on('will-attach-webview', (e) => e.preventDefault());
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    installSessionGuards();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
