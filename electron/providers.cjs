'use strict';

/**
 * 主进程侧的服务商白名单。
 *
 * 这里只保留“请求要发到哪里、用哪种 wire format”，不包含 Key。
 * 渲染进程只能提交 provider id / Base URL / 模型名，真正的 URL 与鉴权头由主进程构建。
 */
const PROVIDERS = {
  deepseek: { id: 'deepseek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1' },
  openai: { id: 'openai', kind: 'openai', baseUrl: 'https://api.openai.com/v1' },
  anthropic: { id: 'anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1' },
  gemini: { id: 'gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
  mimo: { id: 'mimo', kind: 'openai', baseUrl: 'https://api.xiaomimimo.com/v1' },
  moonshot: { id: 'moonshot', kind: 'openai', baseUrl: 'https://api.moonshot.cn/v1' },
  zhipu: { id: 'zhipu', kind: 'openai', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  qwen: { id: 'qwen', kind: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  siliconflow: { id: 'siliconflow', kind: 'openai', baseUrl: 'https://api.siliconflow.cn/v1' },
  openrouter: { id: 'openrouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1' },
  ollama: { id: 'ollama', kind: 'openai', baseUrl: 'http://localhost:11434/v1' },
  custom: { id: 'custom', kind: 'openai', baseUrl: '' },
};

function providerById(id) {
  return Object.prototype.hasOwnProperty.call(PROVIDERS, id) ? PROVIDERS[id] : null;
}

module.exports = { PROVIDERS, providerById };
