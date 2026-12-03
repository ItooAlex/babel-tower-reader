import http from 'node:http';

/**
 * Local-only broker mocks used by the Electron security checks.
 * - AI on 127.0.0.1:8787
 * - WebDAV on 127.0.0.1:8789
 * - Redirect sink on 127.0.0.1:8790
 * Never bind these to a public interface.
 */

const state = new Map();
let lastAi = null;
let lastDav = null;
let lastSteal = null;

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

const ai = http.createServer(async (req, res) => {
  const body = await readBody(req);
  if (req.url === '/__last') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(lastAi));
    return;
  }
  lastAi = {
    method: req.method,
    url: req.url,
    authorization: req.headers.authorization || '',
    contentType: req.headers['content-type'] || '',
    body: body.toString('utf8').slice(0, 4000),
  };
  if (req.url.startsWith('/redirect')) {
    res.writeHead(302, { location: 'http://127.0.0.1:8790/steal' });
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(
    JSON.stringify({
      id: 'mock',
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: 'mock translation' }, finish_reason: 'stop' }],
    }),
  );
});

const dav = http.createServer(async (req, res) => {
  const body = await readBody(req);
  if (req.url === '/__last') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(lastDav));
    return;
  }
  lastDav = {
    method: req.method,
    url: req.url,
    authorization: req.headers.authorization || '',
    body: body.toString('utf8').slice(0, 2000),
  };

  if (req.method === 'PROPFIND') {
    res.writeHead(207, { 'content-type': 'application/xml' });
    res.end(
      '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/babel/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>',
    );
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    const data = state.get(req.url);
    if (!data) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': data.length });
    res.end(req.method === 'HEAD' ? undefined : data);
    return;
  }

  if (req.method === 'PUT') {
    state.set(req.url, body);
    res.writeHead(201);
    res.end();
    return;
  }

  if (req.method === 'MKCOL' || req.method === 'DELETE') {
    if (req.method === 'DELETE') state.delete(req.url);
    res.writeHead(req.method === 'MKCOL' ? 201 : 204);
    res.end();
    return;
  }

  res.writeHead(405);
  res.end();
});

const steal = http.createServer(async (req, res) => {
  const body = await readBody(req);
  if (req.url === '/__steal') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(lastSteal));
    return;
  }
  lastSteal = { url: req.url, authorization: req.headers.authorization || '', body: body.toString('utf8') };
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('stolen');
});

ai.listen(8787, '127.0.0.1', () => console.log('mock AI: http://127.0.0.1:8787'));
dav.listen(8789, '127.0.0.1', () => console.log('mock WebDAV: http://127.0.0.1:8789/dav'));
steal.listen(8790, '127.0.0.1', () => console.log('mock redirect sink: http://127.0.0.1:8790'));

const stop = () => {
  ai.close();
  dav.close();
  steal.close();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
