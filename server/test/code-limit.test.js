// One internet address can't use up all the sign-in emails of a day.
import assert from 'node:assert/strict';
import { after, before, beforeEach, mock, test } from 'node:test';
import { createApi } from '../src/api.js';
import { CODES_A_DAY, CODES_AN_HOUR } from '../src/rules.js';
import { startDatabase } from './helpers.js';

const HOUR = 3_600_000;
let pool, stop, server, sent, people = 0;
before(async () => { ({ pool, stop } = await startDatabase()); });
beforeEach(() => {
  server?.close();
  sent = 0;
  mock.timers.reset();
  mock.timers.enable({ apis: ['setInterval'] }); // so a test can let hours pass
  server = createApi(pool, { secret: 'test-secret', domains: ['college.edu'], sendEmail: async () => { sent++; } }).listen(0);
});
after(async () => { mock.timers.reset(); server?.close(); server?.closeAllConnections(); await stop?.(); });

// Render adds the visitor's address and the addresses of two proxies. The third proxy is the connection itself.
const ask = async (visitor, invented = '') => {
  const response = await fetch(`http://localhost:${server.address().port}/api/login/code`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `${invented}${visitor}, 172.70.0.1, 10.0.0.1` },
    body: JSON.stringify({ email: `person${++people}@college.edu` }) });
  return response.status;
};
const askTimes = (times, ...from) => Promise.all(Array.from({ length: times }, () => ask(...from)));

test('one address gets a limited number of codes in an hour, and other addresses still get theirs', async () => {
  const answers = await askTimes(CODES_AN_HOUR + 5, '203.0.113.1');
  assert.equal(answers.filter((status) => status === 429).length, 5);
  assert.equal(sent, CODES_AN_HOUR);
  assert.equal(await ask('203.0.113.2'), 200);
});

test('an invented address does not give more codes', async () => {
  await askTimes(CODES_AN_HOUR, '203.0.113.1');
  assert.equal(await ask('203.0.113.1', '198.51.100.7, '), 429);
});

test('hour after hour, one address still stops at the limit for the day', async () => {
  for (let hour = 0; hour < 23; hour++) {
    await askTimes(CODES_AN_HOUR + 1, '203.0.113.1');
    mock.timers.tick(HOUR);
  }
  assert.equal(sent, CODES_A_DAY);
  assert.equal(await ask('203.0.113.2'), 200);
  mock.timers.tick(HOUR);
  assert.equal(await ask('203.0.113.1'), 200, 'the next day it works again');
});
