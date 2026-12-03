import http from 'node:http';

const PORT = Number(process.env.PORT || 8788);
let lastMethod = '';
let lastBody = '';

const server = http.createServer((req, res) => {
  if (req.url === '/__last') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ method: lastMethod, body: lastBody }));
    return;
  }
  if (req.url !== '/v1/chat/completions') {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
    return;
  }
  lastMethod = req.method || '';
  if (req.method !== 'POST') {
    res.writeHead(405, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        timestamp: Date.now(),
        path: '/v1/chat/completions',
        status: 405,
        error: 'Method Not Allowed',
        requestId: 'mock-405',
      }),
    );
    return;
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    lastBody = body;
    if (req.headers.authorization !== 'Bearer test-key') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Invalid API Key', code: '401' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'mock',
        model: 'mimo-v2.6-flash',
        choices: [{ message: { role: 'assistant', content: '正常' } }],
      }),
    );
  });
});

server.listen(PORT, '127.0.0.1', () => console.log(`mock listening on ${PORT}`));
