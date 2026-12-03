// 本地假 AI 服务：模拟 OpenAI 兼容接口，用于端到端验证
import http from 'node:http';

const PORT = 8787;

function buildReply(text) {
  const pick = (re) => text.match(re)?.[1] ?? '';
  if (text.includes('请解释英文单词')) {
    const word = pick(/请解释英文单词「(.+?)」/) || 'word';
    return JSON.stringify({
      lemma: word.toLowerCase(),
      phonetic: '/ˈtestɪŋ/',
      pos: 'n.',
      zh: '（测试释义）' + word + '：此处表示一种用于验证流程的样例词义',
      en: 'a sample meaning used to verify the pipeline',
      example: 'She gave the word a second look, as if it might mean something else.',
      exampleZh: '她又看了那个词一眼，仿佛它还可能另有含义。',
      collocations: ['in other words', 'word for word'],
      level: 'B1',
      etymology: '测试用词源',
    });
  }
  if (text.includes('请分析这个英文句子')) {
    const s = pick(/"([\s\S]+?)"/) || '';
    return JSON.stringify({
      translation: '（测试译文）' + s.slice(0, 40) + '……',
      literal: '（直译）按原文语序逐词对应。',
      grammar: {
        structure: '主句 + 时间状语从句',
        points: [
          { title: '过去完成时', detail: 'had folded 表示在另一个过去动作之前已经完成，用来交代更早的背景。' },
          { title: 'so that 结构', detail: 'so she could sleep 表目的，口语中常省略 that。' },
        ],
      },
      vocab: [
        { word: 'folded', lemma: 'fold', pos: 'v.', zh: '折叠；把…叠起来', note: 'fold a coat 把外套叠好' },
        { word: 'beneath', lemma: 'beneath', pos: 'prep.', zh: '在…下方', note: '比 under 更书面' },
      ],
      nuance: '叙述语气平静，带一点回忆的暖意。',
    });
  }
  const ids = [...text.matchAll(/^\[(\d+)\]\s*(.+)$/gm)];
  const ps = [...text.matchAll(/<p id="(\d+)">([\s\S]*?)<\/p>/g)];
  const items = [];
  if (ps.length) {
    for (const m of ps) items.push({ i: Number(m[1]), zh: '【测试译文】' + m[2].replace(/<[^>]+>/g, '').slice(0, 28) + '……' });
  } else {
    for (const m of ids) items.push({ i: Number(m[1]), zh: '【测试译文】' + m[2].slice(0, 24) + '……' });
  }
  if (!items.length) return 'ok';
  return JSON.stringify({ items });
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,GET,OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    let payload = {};
    try {
      payload = JSON.parse(body || '{}');
    } catch {
      /* ignore */
    }
    const text = (payload.messages ?? []).map((m) => m.content).join('\n');
    const reply = buildReply(text);
    console.log(new Date().toISOString().slice(11, 19), 'req', (payload.model ?? '-'), 'stream=' + !!payload.stream, 'len=' + reply.length);

    if (payload.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const chunks = reply.match(/[\s\S]{1,24}/g) ?? [''];
      let i = 0;
      const timer = setInterval(() => {
        if (i >= chunks.length) {
          res.write('data: [DONE]\n\n');
          clearInterval(timer);
          res.end();
          return;
        }
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunks[i] } }] })}\n\n`);
        i++;
      }, 12);
      res.on('close', () => clearInterval(timer));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'chatcmpl-mock',
        object: 'chat.completion',
        model: payload.model ?? 'mock',
        choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
      }),
    );
  });
});

server.listen(PORT, () => console.log('mock ai on http://localhost:' + PORT + '/v1'));
