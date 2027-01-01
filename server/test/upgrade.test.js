// A new server changes the tables while another server works.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { upgradeSchema } from '../src/db.js';
import { startDatabase } from './helpers.js';

let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop?.());

test('the new server and a working server wait for each other: the new one tries again', async () => {
  const working = await pool.connect();
  await working.query(`SET deadlock_timeout = '1min'`); // so PostgreSQL stops the new server, and not this one
  await working.query('BEGIN');
  await working.query('SELECT 1 FROM asks');
  const upgrade = upgradeSchema(pool).then(() => 'done', (error) => error.message);
  // The new server has item_types now, and waits for asks.
  const waits = `SELECT 1 FROM pg_locks WHERE relation = 'asks'::regclass AND NOT granted`;
  for (const end = Date.now() + 5000; !(await pool.query(waits)).rowCount;) assert.ok(Date.now() < end, 'the new server never waited');
  await working.query('SELECT 1 FROM item_types');
  await working.query('COMMIT');
  await working.query('RESET deadlock_timeout');
  working.release();
  assert.equal(await upgrade, 'done');
});
