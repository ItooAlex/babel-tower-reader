import { platform } from '@/core/util';
import { base64ToBlob, basicAuthHeader, blobToBase64, netRequest, syncRequest } from '@/core/net';
import type { NetOptions, NetResponse } from '@/core/net';
import type { SyncConfig } from '@/core/types';
import { listDirBridge, readFileBridge, writeFileBridge } from './folder';

function joinUrl(...parts: string[]): string {
  const [base, ...rest] = parts;
  let url = base.replace(/\/+$/, '');
  for (const p of rest) {
    if (!p) continue;
    url += '/' + p.replace(/^\/+|\/+$/g, '').split('/').map(encodeURIComponent).join('/');
  }
  return url;
}

export function assertSafeRelative(rel: string): string {
  const value = String(rel ?? '');
  if (value.includes('\0') || value.includes('\\')) throw new Error('同步路径包含非法字符');
  const parts = value.split('/').filter((s) => s && s !== '.');
  for (const part of parts) {
    let decoded = part;
    // 最多解三层，拦住双重编码的 ..、/ 和 \。
    for (let round = 0; round < 3; round += 1) {
      try {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      } catch {
        throw new Error('同步路径编码不合法');
      }
    }
    if (decoded === '..' || decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) {
      throw new Error('同步路径不能包含 ..');
    }
  }
  return parts.join('/');
}

/** 极简 WebDAV 客户端：够用即可，支持坚果云 / Nextcloud / 群晖 / 通用 DAV */
export class WebDAV {
  private broker: boolean;

  constructor(
    private baseUrl: string,
    private username: string,
    private password: string,
    private basePath = '',
    broker = platform.isElectron,
  ) {
    this.broker = broker;
  }

  private headers(extra: Record<string, string> = {}) {
    if (this.broker) return { ...extra };
    return {
      Authorization: basicAuthHeader(this.username, this.password),
      ...extra,
    };
  }

  private url(path = '') {
    return joinUrl(this.baseUrl, this.basePath, path);
  }

  private relative(path = '') {
    return [this.basePath, path].filter(Boolean).join('/');
  }

  private async send(path: string, opts: Omit<NetOptions, 'url'>): Promise<NetResponse> {
    if (this.broker) {
      return syncRequest({
        path: this.relative(path),
        method: opts.method,
        headers: this.headers(opts.headers),
        body: opts.body,
        bodyBase64: opts.bodyBase64,
        responseType: opts.responseType,
        timeoutMs: opts.timeoutMs,
      });
    }
    return netRequest({
      ...opts,
      url: this.url(path),
      headers: this.headers(opts.headers),
    });
  }

  async test(): Promise<void> {
    const res = await this.send('', {
      method: 'PROPFIND',
      headers: { Depth: '0', 'Content-Type': 'application/xml' },
      body: '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>',
      timeoutMs: 20000,
    });
    if (res.status === 401 || res.status === 403) throw new Error('用户名或密码不正确（401/403）');
    if (res.status === 404) throw new Error('WebDAV 地址不存在（404），请检查 URL');
    if (res.status >= 400 && res.status !== 405) throw new Error(`连接失败：HTTP ${res.status} ${res.error ?? ''}`);
    if (res.status === 0) throw new Error(res.error || '网络不可达');
  }

  async ensureDir(path: string): Promise<void> {
    const segments = assertSafeRelative(path).split('/').filter(Boolean);
    let cur = '';
    for (const seg of segments) {
      cur += '/' + seg;
      await this.send(cur, {
        method: 'MKCOL',
        headers: { 'Content-Type': 'application/xml' },
      });
    }
  }

  async getText(path: string): Promise<string | null> {
    const res = await this.send(path, { method: 'GET' });
    if (res.status === 404) return null;
    if (res.status >= 400) throw new Error(`读取失败 HTTP ${res.status}`);
    return res.text;
  }

  async putText(path: string, text: string): Promise<void> {
    await this.ensureDir(path.split('/').slice(0, -1).join('/'));
    const res = await this.send(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json;charset=utf-8' },
      body: text,
      timeoutMs: 60000,
    });
    if (res.status >= 400) throw new Error(`写入失败 HTTP ${res.status}`);
  }

  async getBase64(path: string): Promise<string | null> {
    const res = await this.send(path, {
      method: 'GET',
      responseType: 'base64',
      timeoutMs: 180000,
    });
    if (res.status === 404) return null;
    if (res.status >= 400) throw new Error(`下载失败 HTTP ${res.status}`);
    return res.text;
  }

  async putBinary(path: string, blob: Blob): Promise<void> {
    await this.ensureDir(path.split('/').slice(0, -1).join('/'));
    const b64 = await blobToBase64(blob);
    const res = await this.send(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      bodyBase64: b64,
      timeoutMs: 300000,
    });
    if (res.status >= 400) throw new Error(`上传失败 HTTP ${res.status}`);
  }

  async getBlob(path: string): Promise<Blob | null> {
    const b64 = await this.getBase64(path);
    return b64 === null ? null : base64ToBlob(b64);
  }

  async putBlob(path: string, blob: Blob): Promise<void> {
    await this.putBinary(path, blob);
  }

  async list(path: string): Promise<{ name: string; size: number }[]> {
    const res = await this.send(path, {
      method: 'PROPFIND',
      headers: { Depth: '1', 'Content-Type': 'application/xml' },
      body: '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><getcontentlength/><resourcetype/></prop></propfind>',
      timeoutMs: 30000,
    });
    if (res.status === 404) return [];
    if (res.status >= 400) return [];
    const out: { name: string; size: number }[] = [];
    const blocks = res.text.split(/<[^>]*response[^>]*>/i).slice(1);
    for (const block of blocks) {
      const href = block.match(/<[^>]*href[^>]*>([\s\S]*?)<\/[^>]*href>/i)?.[1] ?? '';
      if (!href) continue;
      let name = '';
      try {
        name = decodeURIComponent(href.replace(/\/+$/, '').split('/').pop() ?? '');
      } catch {
        continue;
      }
      if (!name || name === '.' || name === '..') continue;
      const size = Number(block.match(/<[^>]*getcontentlength[^>]*>(\d+)</i)?.[1] ?? 0);
      out.push({ name, size });
    }
    return out;
  }
}

export interface RemoteStore {
  test(): Promise<void>;
  getText(path: string): Promise<string | null>;
  putText(path: string, text: string): Promise<void>;
  getBlob(path: string): Promise<Blob | null>;
  putBlob(path: string, blob: Blob): Promise<void>;
  list(dir: string): Promise<{ name: string; size: number }[]>;
}

export class FolderStore implements RemoteStore {
  constructor(private root: string) {}

  private p(rel: string) {
    const safe = assertSafeRelative(rel);
    return `${this.root.replace(/[\\/]+$/, '')}/${safe}`;
  }

  async test(): Promise<void> {
    const ok = await writeFileBridge(this.p('.babel-test'), 'ok');
    if (!ok) throw new Error('无法写入该文件夹');
  }

  async getText(path: string): Promise<string | null> {
    const buf = await readFileBridge(this.p(path));
    if (!buf) return null;
    return new TextDecoder().decode(buf);
  }

  async putText(path: string, text: string): Promise<void> {
    await writeFileBridge(this.p(path), text);
  }

  async getBlob(path: string): Promise<Blob | null> {
    const buf = await readFileBridge(this.p(path));
    return buf ? new Blob([buf]) : null;
  }

  async putBlob(path: string, blob: Blob): Promise<void> {
    await writeFileBridge(this.p(path), await blob.arrayBuffer());
  }

  async list(dir: string): Promise<{ name: string; size: number }[]> {
    const items = await listDirBridge(this.p(dir));
    return items.filter((i) => !i.isDir).map((i) => ({ name: i.name, size: i.size }));
  }
}

/** Electron 下先向主进程注册同步地址；主进程会按主机做一次用户确认。 */
export async function makeStore(cfg: SyncConfig, password = ''): Promise<RemoteStore> {
  if (cfg.kind === 'folder') {
    if (platform.isAndroid) throw new Error('Android 暂不支持文件夹同步，请改用 WebDAV');
    if (!cfg.localFolder.trim()) throw new Error('请选择同步文件夹');
    return new FolderStore(cfg.localFolder);
  }
  if (!cfg.url.trim()) throw new Error('请填写 WebDAV 地址');
  if (platform.isElectron) {
    if (!window.babel?.syncConfigure) throw new Error('同步 broker 不可用');
    const ok = await window.babel.syncConfigure({
      baseUrl: cfg.url,
      username: cfg.username,
      remoteDir: cfg.remoteDir,
    });
    if (!ok) throw new Error('未授权同步地址，已取消本次同步');
    return new WebDAV(cfg.url, cfg.username, '', '', true);
  }
  return new WebDAV(cfg.url, cfg.username, password, cfg.remoteDir, false);
}
