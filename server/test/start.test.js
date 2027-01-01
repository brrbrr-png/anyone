import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as webpush from 'web-push';
import { createPool, transaction } from '../src/db.js';
import { start } from '../src/start.js';
import { startDatabase } from './helpers.js';

let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop?.().catch(() => {})); // the app closes the pool itself

test('the server survives when the database drops every connection, waiting or busy', async () => {
  const mine = createPool(pool.options.connectionString, { application_name: 'dropped', max: 3 });
  const drop = () => pool.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'dropped'`);
  const noticed = async (gone) => { for (let i = 0; !gone() && i < 1000; i++) await new Promise((next) => setTimeout(next, 10)); assert.ok(gone()); };
  await Promise.all([1, 2, 3].map(() => mine.query('SELECT pg_sleep(0.05)')));
  assert.equal((await drop()).rowCount, 3);
  await noticed(() => mine.totalCount === 0); // without a listener, the error stops this whole process here
  const busy = transaction(mine, async (db) => {
    let lost = false;
    db.once('error', () => { lost = true; });
    await drop();
    await noticed(() => lost);
    await db.query('SELECT 1');
  });
  await assert.rejects(busy);
  assert.equal((await mine.query('SELECT 1 AS ok')).rows[0].ok, 1, 'the next query gets a new connection');
  await mine.end();
});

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
