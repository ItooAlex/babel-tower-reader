import { platform } from '@/core/util';

export interface NetOptions {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  bodyBase64?: string;
  responseType?: 'text' | 'base64';
  timeoutMs?: number;
}

export interface NetResponse {
  status: number;
  text: string;
  headers?: Record<string, string>;
  error?: string;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as any);
  }
  return btoa(binary);
}

export interface SyncRequestOptions extends Omit<NetOptions, 'url'> {
  path: string;
}

/** Electron 主进程 WebDAV broker：相对路径 + 主进程附加 Basic Auth。 */
export async function syncRequest(opts: SyncRequestOptions): Promise<NetResponse> {
  if (!window.babel?.syncRequest) {
    return { status: 0, text: '', error: '同步 broker 不可用' };
  }
  return window.babel.syncRequest(opts);
}

export async function netRequest(opts: NetOptions): Promise<NetResponse> {
  if (platform.isElectron) {
    // Electron 不再暴露通用 HTTP 代理；AI 走 ai:request，WebDAV 走 sync:request。
    return { status: 0, text: '', error: 'Electron 下不允许通用 HTTP 请求' };
  }

  if (platform.isAndroid) {
    try {
      const { CapacitorHttp } = await import('@capacitor/core');
      const res = await CapacitorHttp.request({
        url: opts.url,
        method: (opts.method ?? 'GET') as any,
        headers: opts.headers,
        // dataType=file 让原生层把 base64 直接解码成原始字节；data URL 会被当成文本上传。
        data: opts.bodyBase64 ?? opts.body,
        dataType: opts.bodyBase64 ? 'file' : undefined,
        responseType: opts.responseType === 'base64' ? 'arraybuffer' : 'text',
        connectTimeout: 20000,
        readTimeout: opts.timeoutMs ?? 60000,
      });
      let text = typeof res.data === 'string' ? res.data : '';
      if (opts.responseType === 'base64' && res.data && typeof res.data !== 'string') {
        // 原生 Android 返回 base64 字符串；Web fallback 可能返回 ArrayBuffer/Blob。
        if (res.data instanceof ArrayBuffer) text = toBase64(res.data);
        else if (res.data instanceof Blob) text = await blobToBase64(res.data);
        else text = '';
      }
      return { status: res.status, text, headers: res.headers as any };
    } catch (e) {
      return { status: 0, text: '', error: String((e as Error)?.message ?? e) };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 60000);
  try {
    const res = await fetch(opts.url, {
      method: opts.method ?? 'GET',
      headers: opts.headers,
      body: opts.bodyBase64 ? Uint8Array.from(atob(opts.bodyBase64), (c) => c.charCodeAt(0)) : opts.body,
      signal: controller.signal,
    });
    const text = opts.responseType === 'base64' ? toBase64(await res.arrayBuffer()) : await res.text();
    return { status: res.status, text };
  } catch (e) {
    return { status: 0, text: '', error: String((e as Error)?.message ?? e) };
  } finally {
    clearTimeout(timer);
  }
}

export function basicAuthHeader(username: string, password: string): string {
  const raw = `${username}:${password}`;
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `Basic ${btoa(binary)}`;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  return toBase64(buf);
}

export function base64ToBlob(b64: string, mime = 'application/octet-stream'): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
