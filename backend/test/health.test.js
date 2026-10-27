const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');

// Start the app on a random free port, call GET /health, then stop it.
async function getHealth(checkDatabase) {
  const server = createApp({ checkDatabase }).listen(0);
  try {
    const { port } = server.address();
    const res = await fetch(`http://localhost:${port}/health`);
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('GET /health returns 200 when the database is reachable', async () => {
  const { status, body } = await getHealth(async () => true);
  assert.strictEqual(status, 200);
  assert.strictEqual(body.status, 'ok');
  assert.strictEqual(body.database, 'reachable');
  assert.strictEqual(typeof body.uptime_seconds, 'number');
});

test('GET /health returns 503 when the database is unreachable', async () => {
  const { status, body } = await getHealth(async () => false);
  assert.strictEqual(status, 503);
  assert.strictEqual(body.status, 'degraded');
  assert.strictEqual(body.database, 'unreachable');
});
