import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as webpush from 'web-push';
import { start } from '../src/start.js';
import { startDatabase } from './helpers.js';

let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop?.().catch(() => {})); // the app closes the pool itself

test('the real server refuses a weak secret, starts, answers, and stops cleanly', async () => {
  const { publicKey, privateKey } = webpush.generateVAPIDKeys();
  const env = { APP_SECRET: 'a-long-enough-secret', COLLEGE_DOMAINS: 'college.edu', PORT: '0',
    VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_CONTACT: 'mailto:test@college.edu' };
  await assert.rejects(start(pool, { ...env, APP_SECRET: 'short' }), /APP_SECRET/);
  const { rows: [campus] } = await pool.query(`INSERT INTO blocks (name) VALUES ('Manipal') RETURNING id`);
  const app = await start(pool, env);
  const response = await fetch(`http://localhost:${app.port}/api/health`);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal((await pool.query('SELECT 1 FROM areas WHERE block_id = $1', [campus.id])).rowCount, 23, 'the hostels are there without any setup');
  await app.stop();
  await assert.rejects(fetch(`http://localhost:${app.port}/api/health`));
});
