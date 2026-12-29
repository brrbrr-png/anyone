import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { keepAwake } from '../src/awake.js';

test('the server visits its own address again and again, also after a failed visit', async () => {
  const visits = [];
  const site = createServer((req, res) => { visits.push(req.url); if (visits.length === 1) req.socket.destroy(); else res.end('ok'); }).listen(0);
  await once(site, 'listening');
  const timer = keepAwake(`http://localhost:${site.address().port}`, 20);
  while (visits.length < 3) await once(site, 'request');
  clearInterval(timer);
  site.close();
  assert.deepEqual([...new Set(visits)], ['/api/health']);
});

test('without a public address it does nothing', () => assert.equal(keepAwake(undefined), undefined));
