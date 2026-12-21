const http = require('http');

const PAGE = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MiteDJ</title>
</head>
<body>
<p>MiteDJ переехал на <a href="https://mitedj.pages.dev">mitedj.pages.dev</a></p>
</body>
</html>`;

function listen() {
  const server = http.createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    } catch {
      pathname = '/';
    }
    if (pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('ok');
      return;
    }
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(PAGE);
  });
  const port = Number(process.env.PORT) || 10000;
  // Render's edge reuses a connection for longer than Node keeps it. The next
  // request on that connection is a 502, and a room link is the one people reload.
  server.keepAliveTimeout = 120000;
  server.headersTimeout = 125000;
  server.listen(port, '0.0.0.0', () => console.log(`listening ${port}`));
}

if (require.main === module) listen();

module.exports = { listen };
