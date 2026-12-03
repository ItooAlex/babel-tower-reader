import { platform } from '@/core/util';

export interface HttpRequest {
  url: string;
  method?: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Electron 主进程 broker 使用；Web/Android 仍使用上面的 url/headers。 */
  provider: string;
  baseUrl: string;
  model: string;
}

export interface HttpResponse {
  status: number;
  text: string;
}

export class HttpError extends Error {
  status: number;
  body: string;
  constructor(status: number, body: string, message?: string) {
    super(message ?? `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

/** Electron 主进程代理：URL 与鉴权头由主进程构建，渲染进程不接触 Key。 */
async function electronRequest(req: HttpRequest): Promise<HttpResponse> {
  const res = await window.babel!.aiRequest({
    provider: req.provider,
    baseUrl: req.baseUrl,
    model: req.model,
    body: req.body ?? '',
    timeoutMs: req.timeoutMs,
  });
  return { status: res.status, text: res.text };
}

async function electronStream(req: HttpRequest, onChunk: (t: string) => void, signal?: AbortSignal): Promise<string> {
  const id = Math.random().toString(36).slice(2);
  let acc = '';
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => {
      window.babel!.aiAbort(id);
      finish(() => reject(new DOMException('Aborted', 'AbortError')));
    };
    const off = window.babel!.onAiEvent((evt) => {
      if (evt.id !== id) return;
      if (evt.type === 'chunk') {
        acc += evt.text ?? '';
        onChunk(evt.text ?? '');
      } else if (evt.type === 'done') {
        off();
        finish(() => resolve(acc));
      } else if (evt.type === 'error') {
        off();
        finish(() => reject(new HttpError(evt.status ?? 0, acc, evt.message)));
      }
    });
    signal?.addEventListener('abort', onAbort);
    window.babel!.aiStreamStart({
      id,
      provider: req.provider,
      baseUrl: req.baseUrl,
      model: req.model,
      body: req.body ?? '',
      timeoutMs: req.timeoutMs,
    }).catch((e) => {
      off();
      finish(() => reject(e));
    });
  });
}

/** Android / iOS：Capacitor 原生 HTTP，绕过 WebView 的 CORS 限制（无流式） */
async function capacitorRequest(req: HttpRequest): Promise<HttpResponse> {
  if (req.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const { CapacitorHttp } = await import('@capacitor/core');
  const res = await CapacitorHttp.request({
    url: req.url,
    method: (req.method ?? 'POST') as any,
    headers: req.headers,
    data: req.body ? JSON.parse(req.body) : undefined,
    responseType: 'text',
    connectTimeout: Math.min(30000, req.timeoutMs ?? 30000),
    readTimeout: req.timeoutMs ?? 120000,
  });
  if (req.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
  return { status: res.status, text };
}

async function webRequest(req: HttpRequest): Promise<HttpResponse> {
  const res = await fetch(req.url, {
    method: req.method ?? 'POST',
    headers: req.headers,
    body: req.body,
    signal: req.signal,
  });
  const text = await res.text();
  return { status: res.status, text };
}

export async function httpRequest(req: HttpRequest): Promise<HttpResponse> {
  if (platform.isElectron) return electronRequest(req);
  try {
    return await webRequest(req);
  } catch (e) {
    if (platform.isAndroid) return capacitorRequest(req);
    throw e;
  }
}

/** 统一入口：能流式就流式，不能则退化为一次性返回 */
export async function httpStream(
  req: HttpRequest,
  onChunk: (t: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (platform.isElectron) return electronStream(req, onChunk, signal);
  try {
    const res = await fetch(req.url, { method: req.method ?? 'POST', headers: req.headers, body: req.body, signal });
    if (!res.ok) {
      const text = await res.text();
      throw new HttpError(res.status, text);
    }
    if (!res.body) {
      const text = await res.text();
      onChunk(text);
      return text;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let acc = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const piece = decoder.decode(value, { stream: true });
      acc += piece;
      onChunk(piece);
    }
    return acc;
  } catch (e) {
    if (platform.isAndroid && (e instanceof TypeError || (e as any)?.name === 'TypeError')) {
      const res = await capacitorRequest(req);
      if (res.status >= 400) throw new HttpError(res.status, res.text);
      onChunk(res.text);
      return res.text;
    }
    throw e;
  }
}

export function describeHttpError(e: unknown): string {
  if (e instanceof HttpError) {
    const body = e.body.slice(0, 400);
    if (e.status === 0) return '网络请求失败：无法连接到服务，请检查 Base URL、网络或代理设置。';
    if (e.status === 401 || e.status === 403) return 'API Key 无效或无权限，请到设置中检查密钥。';
    if (e.status === 404) return '接口或模型不存在，请检查 Base URL 与模型名称。';
    if (e.status === 429) return '请求过于频繁或额度用尽，请稍后再试。';
    if (e.status === 400) return `请求被拒绝：${body}`;
    if (e.status >= 500) return `服务端错误（${e.status}），请稍后重试。`;
    return `请求失败（${e.status}）：${body}`;
  }
  if (e instanceof TypeError) return '网络请求失败：可能是网络不可达，或该服务不允许跨域访问。';
  if (e instanceof DOMException && e.name === 'AbortError') return '已取消。';
  return e instanceof Error ? e.message : String(e);
}
