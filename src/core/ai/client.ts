import { idb, STORES } from '@/core/idb';
import { platform, sha1, sleep } from '@/core/util';
import type { AIConfig } from '@/core/types';
import { aiKeyFor, getSecret, hasSecret } from '@/core/secrets';
import { PROVIDERS, providerById } from './providers';
import { HttpError, describeHttpError, httpRequest, httpStream } from './http';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CompleteOptions {
  system?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  onDelta?: (full: string) => void;
  /** 缓存命名空间（同一任务同一文本可复用） */
  cacheTag?: string;
  noCache?: boolean;
  timeoutMs?: number;
}

interface CacheRec {
  key: string;
  value: string;
  at: number;
}

const inflight = new Map<string, Promise<string>>();
let active = 0;
const queue: (() => void)[] = [];

async function acquire(limit: number): Promise<void> {
  if (active < limit) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  active++;
}

function release(): void {
  active--;
  const next = queue.shift();
  if (next) next();
}

export function cacheKey(cfg: AIConfig, opts: CompleteOptions): string {
  const provider = providerById(cfg.provider);
  return [
    cfg.provider,
    cfg.model.trim(),
    (cfg.baseUrl || provider.baseUrl).trim(),
    opts.cacheTag ?? '',
    opts.system ?? '',
    opts.messages.map((m) => `${m.role}:${m.content}`).join('\n---\n'),
    opts.maxTokens ?? cfg.maxTokens,
    opts.temperature ?? cfg.temperature,
  ].join('|');
}

export async function getCached(key: string): Promise<string | null> {
  const hash = await sha1(key);
  const rec = await idb.get<CacheRec>(STORES.aiCache, hash);
  return rec?.value ?? null;
}

export async function putCached(key: string, value: string): Promise<void> {
  const hash = await sha1(key);
  await idb.put(STORES.aiCache, { key: hash, value, at: Date.now() });
}

export async function clearAICache(): Promise<void> {
  await idb.clear(STORES.aiCache);
}

export async function aiCacheSize(): Promise<number> {
  return idb.count(STORES.aiCache);
}

interface BuiltRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
  kind: 'openai' | 'anthropic' | 'gemini';
}

function assertUsableConfig(cfg: AIConfig): void {
  if (!PROVIDERS.some((p) => p.id === cfg.provider)) {
    throw new Error('未知的 AI 服务商，请重新选择服务商。');
  }
  const provider = providerById(cfg.provider);
  if (!cfg.model?.trim()) throw new Error('请填写模型名称。');
  const base = (cfg.baseUrl || provider.baseUrl).trim();
  if (!base) throw new Error('请填写 Base URL。');
  if (!/^https?:\/\//i.test(base)) throw new Error('Base URL 必须以 http:// 或 https:// 开头。');
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error('Base URL 格式不正确，请填写完整地址，例如 https://api.deepseek.com/v1。');
  }
  if (!url.hostname) throw new Error('Base URL 缺少主机名。');
  if (url.search || url.hash) throw new Error('Base URL 不能包含查询参数或锚点，只填到 /v1 即可。');
  if (/\/(chat\/completions|messages)\/?$/i.test(url.pathname)) {
    throw new Error('Base URL 只填到 /v1，不要包含 /chat/completions 或 /messages。');
  }
}

function buildRequest(cfg: AIConfig, opts: CompleteOptions, stream: boolean, apiKey: string): BuiltRequest {
  const provider = providerById(cfg.provider);
  const base = (cfg.baseUrl || provider.baseUrl).trim().replace(/\/+$/, '');
  const model = cfg.model.trim();
  const temperature = opts.temperature ?? cfg.temperature;
  const maxTokens = opts.maxTokens ?? cfg.maxTokens;

  if (provider.kind === 'anthropic') {
    return {
      url: `${base}/messages`,
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        system: opts.system,
        messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
        stream,
      }),
      kind: 'anthropic' as const,
    };
  }

  if (provider.kind === 'gemini') {
    const action = stream ? 'streamGenerateContent?alt=sse&key=' : 'generateContent?key=';
    return {
      url: `${base}/models/${encodeURIComponent(model)}:${action}${encodeURIComponent(apiKey)}`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: opts.system ? { parts: [{ text: opts.system }] } : undefined,
        contents: opts.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      }),
      kind: 'gemini' as const,
    };
  }

  const isMimo = provider.id === 'mimo';
  return {
    url: `${base}/chat/completions`,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [...(opts.system ? [{ role: 'system', content: opts.system }] : []), ...opts.messages],
      temperature,
      // MiMo 的 OpenAI 兼容接口使用 max_completion_tokens；它把推理 token 也算进来。
      // 阅读器的翻译/释义不需要深度思考，显式关闭可减少延迟与费用。
      ...(isMimo
        ? { max_completion_tokens: maxTokens, thinking: { type: 'disabled' } }
        : { max_tokens: maxTokens }),
      stream,
    }),
    kind: 'openai' as const,
  };
}

function extractText(kind: 'openai' | 'anthropic' | 'gemini', raw: string): string {
  const json = JSON.parse(raw);
  if (kind === 'anthropic') {
    return (json.content ?? []).map((c: any) => c.text ?? '').join('');
  }
  if (kind === 'gemini') {
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    return parts.map((p: any) => p.text ?? '').join('');
  }
  const msg = json.choices?.[0]?.message;
  if (typeof msg?.content === 'string') return msg.content;
  if (Array.isArray(msg?.content)) return msg.content.map((c: any) => c.text ?? '').join('');
  if (json.choices?.[0]?.text) return json.choices[0].text;
  return '';
}

/** 从 SSE 数据块中抽取增量文本 */
function extractDelta(kind: 'openai' | 'anthropic' | 'gemini', payload: string): string {
  try {
    const json = JSON.parse(payload);
    if (kind === 'anthropic') {
      if (json.type === 'content_block_delta') return json.delta?.text ?? '';
      return '';
    }
    if (kind === 'gemini') {
      const parts = json.candidates?.[0]?.content?.parts ?? [];
      return parts.map((p: any) => p.text ?? '').join('');
    }
    return json.choices?.[0]?.delta?.content ?? '';
  } catch {
    return '';
  }
}

/** 把 SSE 字节流切成事件 */
function createSSEParser(kind: 'openai' | 'anthropic' | 'gemini', onText: (t: string) => void) {
  let buf = '';
  return {
    push(chunk: string) {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        const text = extractDelta(kind, data);
        if (text) onText(text);
      }
    },
    flush() {
      if (buf.trim().startsWith('data:')) {
        const data = buf.trim().slice(5).trim();
        if (data && data !== '[DONE]') {
          const text = extractDelta(kind, data);
          if (text) onText(text);
        }
      }
      buf = '';
    },
  };
}

export async function complete(cfg: AIConfig, opts: CompleteOptions): Promise<string> {
  assertUsableConfig(cfg);
  const provider = providerById(cfg.provider);
  // Electron 下渲染进程只能查询“有没有 Key”，真正的 Key 在主进程。
  const apiKey = platform.isElectron ? '' : await getSecret(aiKeyFor(provider.id));
  const keyReady = platform.isElectron ? await hasSecret(aiKeyFor(provider.id)) : !!apiKey;
  if (!keyReady && cfg.provider !== 'ollama') {
    throw new Error('尚未配置 API Key，请到「设置 → AI 服务」中填写。');
  }

  const key = cacheKey(cfg, opts);
  if (!opts.noCache) {
    const cached = await getCached(key);
    if (cached) {
      opts.onDelta?.(cached);
      return cached;
    }
    const running = inflight.get(key);
    if (running && !opts.signal) return running;
  }

  const task = (async () => {
    await acquire(Math.max(1, cfg.concurrency || 3));
    try {
      return await runWithRetry(cfg, opts, key, apiKey);
    } finally {
      release();
    }
  })();

  if (!opts.noCache) {
    inflight.set(key, task);
    task.finally(() => inflight.delete(key));
  }
  return task;
}

async function runWithRetry(cfg: AIConfig, opts: CompleteOptions, key: string, apiKey: string): Promise<string> {
  const provider = providerById(cfg.provider);
  let lastErr: unknown = null;
  const timeoutMs = opts.timeoutMs ?? 120_000;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    opts.signal?.addEventListener('abort', onAbort);

    try {
      const useStream = !!opts.onDelta;
      const req = buildRequest(cfg, opts, useStream, apiKey);
      let text = '';

      if (useStream) {
        let acc = '';
        const parser = createSSEParser(req.kind, (t) => {
          acc += t;
          opts.onDelta?.(acc);
        });
        await httpStream(
          {
            url: req.url,
            method: 'POST',
            headers: req.headers,
            body: req.body,
            provider: cfg.provider,
            baseUrl: cfg.baseUrl || provider.baseUrl,
            model: cfg.model,
          },
          (chunk) => parser.push(chunk),
          controller.signal,
        );
        parser.flush();
        text = acc;
      } else {
        const res = await httpRequest({
          url: req.url,
          method: 'POST',
          headers: req.headers,
          body: req.body,
          signal: controller.signal,
          timeoutMs,
          provider: cfg.provider,
          baseUrl: cfg.baseUrl || provider.baseUrl,
          model: cfg.model,
        });
        if (res.status >= 400 || res.status === 0) throw new HttpError(res.status, res.text);
        text = extractText(req.kind, res.text);
      }

      if (!text.trim()) {
        // 部分服务在流式为空的场景下仍可用非流式
        const fallback = buildRequest(cfg, opts, false, apiKey);
        const res = await httpRequest({
          url: fallback.url,
          method: 'POST',
          headers: fallback.headers,
          body: fallback.body,
          signal: controller.signal,
          timeoutMs,
          provider: cfg.provider,
          baseUrl: cfg.baseUrl || provider.baseUrl,
          model: cfg.model,
        });
        if (res.status >= 400 || res.status === 0) throw new HttpError(res.status, res.text);
        text = extractText(provider.kind, res.text);
      }
      if (!text.trim()) throw new Error('模型没有返回内容，请检查模型名称、Base URL 或输出限制。');
      if (!opts.noCache && key && text.trim()) await putCached(key, text);
      return text;
    } catch (e) {
      lastErr = e;
      if (timedOut) {
        // 超时不是瞬时抖动，重试只会让用户多等 2 个完整超时周期。
        lastErr = new Error(`AI 请求超时（${Math.round(timeoutMs / 1000)} 秒），请检查网络或服务商状态。`);
        break;
      }
      const retryable =
        (e instanceof HttpError && (e.status === 429 || e.status >= 500)) ||
        (e instanceof DOMException && e.name === 'AbortError' && !opts.signal?.aborted);
      if (!retryable || attempt === 2) break;
      await sleep(900 * Math.pow(1.8, attempt) + Math.random() * 400);
    } finally {
      clearTimeout(timeout);
      opts.signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new Error(describeHttpError(lastErr));
}

/** 解析模型输出的 JSON，容忍 ```json 围栏、前后废话、单引号等常见问题 */
export function parseJSONLoose<T>(raw: string): T {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();

  const tryParse = (s: string): T | null => {
    try {
      return JSON.parse(s) as T;
    } catch {
      return null;
    }
  };

  let parsed = tryParse(text);
  if (parsed) return parsed;

  const first = text.search(/[[{]/);
  if (first >= 0) {
    const open = text[first];
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = first; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === open) depth++;
      else if (c === close) {
        depth--;
        if (depth === 0) {
          parsed = tryParse(text.slice(first, i + 1));
          if (parsed) return parsed;
          break;
        }
      }
    }
  }
  // 去掉尾随逗号再试
  const cleaned = text.replace(/,\s*([}\]])/g, '$1');
  parsed = tryParse(cleaned);
  if (parsed) return parsed;

  throw new Error('模型返回的内容无法解析为 JSON');
}

export async function testConnection(cfg: AIConfig): Promise<string> {
  const out = await complete(cfg, {
    system: '你是一个连通性测试助手。',
    messages: [{ role: 'user', content: '只回复两个字：正常' }],
    maxTokens: 20,
    noCache: true,
    timeoutMs: 30000,
  });
  const text = out.trim();
  if (!text) throw new Error('接口已响应，但模型没有返回内容，请检查模型名称或输出限制。');
  return text;
}

export { describeHttpError };
