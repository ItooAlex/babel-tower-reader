export type ProviderKind = 'openai' | 'anthropic' | 'gemini';

export interface ProviderDef {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  models: string[];
  keyHint: string;
  note?: string;
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 深度求索',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyHint: 'sk-…',
    note: '性价比高，中英互译质量稳定',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'o4-mini'],
    keyHint: 'sk-…',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1'],
    keyHint: 'sk-ant-…',
    note: '长句语法解析细致',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    keyHint: 'AIza…',
    note: '免费额度较大',
  },
  {
    id: 'mimo',
    name: 'Xiaomi MiMo 小米',
    kind: 'openai',
    baseUrl: 'https://api.xiaomimimo.com/v1',
    models: ['mimo-v2.6-flash', 'mimo-v2.6-pro', 'mimo-v2.6-pro-ultraspeed'],
    keyHint: 'sk-… 或 tp-…',
    note: 'OpenAI 兼容；Token Plan 需换成专属 Base URL',
  },
  {
    id: 'moonshot',
    name: 'Moonshot Kimi',
    kind: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['kimi-k2-0905-preview', 'moonshot-v1-8k', 'moonshot-v1-32k'],
    keyHint: 'sk-…',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    kind: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4.6', 'glm-4-plus', 'glm-4-flash'],
    keyHint: '…',
  },
  {
    id: 'qwen',
    name: '阿里通义千问',
    kind: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max', 'qwen3-max'],
    keyHint: 'sk-…',
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow 硅基流动',
    kind: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct', 'Qwen/Qwen2.5-7B-Instruct'],
    keyHint: 'sk-…',
    note: '国内聚合，可跑多个开源模型',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: ['openai/gpt-4.1-mini', 'anthropic/claude-sonnet-4.5', 'google/gemini-2.5-flash'],
    keyHint: 'sk-or-…',
    note: '一个 key 调多家模型',
  },
  {
    id: 'ollama',
    name: 'Ollama 本地模型',
    kind: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    models: ['qwen2.5:7b', 'llama3.1:8b', 'gemma2:9b'],
    keyHint: '留空即可',
    note: '完全离线，无需付费',
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 兼容接口',
    kind: 'openai',
    baseUrl: '',
    models: [],
    keyHint: '按服务商要求填写',
    note: '任何兼容 /chat/completions 的服务',
  },
];

export function providerById(id: string): ProviderDef {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
}
