const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const port = Number(process.env.PORT) || 8787;
const parkingCameraUrl = 'https://cctvc.freeway.gov.tw/abs2mjpg/bmjpg?camera=549';
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const server = http.createServer((request, response) => {
  const requestUrl = new URL(request.url, `http://127.0.0.1:${port}`);

  if (requestUrl.pathname === '/parking-stream') {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Cache-Control', 'no-store');

    const upstream = https.get(parkingCameraUrl, {
      headers: {
        Accept: 'multipart/x-mixed-replace',
        'User-Agent': 'Mozilla/5.0',
      },
    }, (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode || 502, {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
        'Content-Type': upstreamResponse.headers['content-type'] || 'multipart/x-mixed-replace',
      });
      upstreamResponse.pipe(response);
    });

    response.on('close', () => upstream.destroy());
    upstream.on('error', () => {
      if (!response.headersSent) response.writeHead(502, { 'Access-Control-Allow-Origin': '*' });
      response.end('停車場即時影像來源暫時無法連線');
    });
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end();
    return;
  }

  const relativePath = decodeURIComponent(requestUrl.pathname === '/' ? 'index.html' : requestUrl.pathname.slice(1));
  const filePath = path.resolve(root, relativePath);
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      response.writeHead(404);
      response.end('Not found');
      return;
    }

    response.writeHead(200, {
      'Content-Type': mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    fs.createReadStream(filePath).pipe(response);
  });
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`交通影像服務已啟動：http://127.0.0.1:${port}/\n`);
});
