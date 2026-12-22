const http = require('http');

const DELETE_ON = Date.UTC(2027, 0, 1);
const ZONE_OFFSET_MS = 7 * 60 * 60 * 1000;

function calendarDay(now) {
  const shifted = new Date(now.getTime() + ZONE_OFFSET_MS);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

function daysUntilDeletion(now = new Date()) {
  return Math.round((DELETE_ON - calendarDay(now)) / 86400000);
}

function daysWord(days) {
  const n10 = days % 10;
  const n100 = days % 100;
  if (n10 === 1 && n100 !== 11) return 'день';
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 'дня';
  return 'дней';
}

function deletionPhrase(now = new Date()) {
  const days = daysUntilDeletion(now);
  if (days < 0) return 'срок удаления уже наступил';
  if (days === 0) return 'будет удалён сегодня';
  return `будет удалён через ${days} ${daysWord(days)}`;
}

function pageHtml(now = new Date()) {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MiteDJ</title>
</head>
<body>
<p>MiteDJ переехал на <a href="https://mitedj.pages.dev">mitedj.pages.dev</a></p>
<p>Этот сайт (<a href="https://mitedj.onrender.com/">https://mitedj.onrender.com/</a>) ${deletionPhrase(now)}.</p>
</body>
</html>`;
}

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
    res.end(pageHtml());
  });
  const port = process.env.PORT === undefined || process.env.PORT === '' ? 10000 : Number(process.env.PORT);
  // Render's edge reuses a connection for longer than Node keeps it. The next
  // request on that connection is a 502, and a room link is the one people reload.
  server.keepAliveTimeout = 120000;
  server.headersTimeout = 125000;
  server.listen(port, '0.0.0.0', () => console.log(`listening ${server.address().port}`));
  return server;
}

if (require.main === module) listen();

module.exports = { listen, pageHtml, daysUntilDeletion, deletionPhrase };
