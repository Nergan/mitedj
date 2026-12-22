const assert = require('node:assert/strict');
const test = require('node:test');
const { once } = require('node:events');

const { listen, pageHtml, daysUntilDeletion, deletionPhrase } = require('./notice');

test('the countdown uses the UTC+7 calendar day', () => {
  assert.equal(daysUntilDeletion(new Date('2026-12-22T05:00:00Z')), 10);
  assert.equal(daysUntilDeletion(new Date('2026-12-31T16:59:00Z')), 1);
  assert.equal(daysUntilDeletion(new Date('2026-12-31T17:00:00Z')), 0);
  assert.equal(daysUntilDeletion(new Date('2027-01-01T16:59:00Z')), 0);
  assert.equal(daysUntilDeletion(new Date('2027-01-01T17:00:00Z')), -1);
});

test('the deletion sentence declines the day count', () => {
  assert.equal(deletionPhrase(new Date('2026-12-31T05:00:00Z')), 'будет удалён через 1 день');
  assert.equal(deletionPhrase(new Date('2026-12-30T05:00:00Z')), 'будет удалён через 2 дня');
  assert.equal(deletionPhrase(new Date('2026-12-22T05:00:00Z')), 'будет удалён через 10 дней');
  assert.equal(deletionPhrase(new Date('2026-12-21T05:00:00Z')), 'будет удалён через 11 дней');
  assert.equal(deletionPhrase(new Date('2026-12-11T05:00:00Z')), 'будет удалён через 21 день');
  assert.equal(deletionPhrase(new Date('2027-01-01T05:00:00Z')), 'будет удалён сегодня');
  assert.equal(deletionPhrase(new Date('2027-01-02T05:00:00Z')), 'срок удаления уже наступил');
});

test('the notice keeps the move link and names the Render address', () => {
  const html = pageHtml(new Date('2026-12-22T05:00:00Z'));
  assert.match(html, /mitedj\.pages\.dev/);
  assert.match(html, /https:\/\/mitedj\.onrender\.com\//);
  assert.match(html, /будет удалён через 10 дней/);
});

test('the notice server answers with the current countdown', async () => {
  process.env.PORT = '0';
  const server = listen();
  try {
    await once(server, 'listening');
    const { port } = server.address();
    const page = await fetch(`http://127.0.0.1:${port}/`);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /MiteDJ переехал/);
    assert.match(html, /https:\/\/mitedj\.onrender\.com\//);
    assert.match(html, /будет удалён|срок удаления уже наступил/);
    const health = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(await health.text(), 'ok');
  } finally {
    server.close();
    await once(server, 'close');
  }
});
