// Things that go wrong in the background, and must not stop the rest.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { bookAhead } from '../src/bookings.js';
import { transaction } from '../src/db.js';
import { tick } from '../src/worker.js';
import { ageBooking, makeBlock, row, soon, startDatabase } from './helpers.js';

let pool, stop;
before(async () => ({ pool, stop } = await startDatabase()));
after(() => stop());

const book = async (b) => (await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(0), to: soon(30) })).bookingId;

test('two transactions that wait for each other: both succeed in the end', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const [x, y] = b.items.map((i) => i.id);
  const lock = (db, id) => db.query('SELECT 1 FROM items WHERE id = $1 FOR UPDATE', [id]);
  let ready = 0, tries = 0;
  const crossing = (first, second) => transaction(pool, async (db) => {
    tries++;
    await lock(db, first);
    ready++;
    while (ready < 2) await new Promise((r) => setTimeout(r, 5));
    await lock(db, second);
    return 'done';
  });
  assert.deepEqual(await Promise.all([crossing(x, y), crossing(y, x)]), ['done', 'done']);
  assert.ok(tries === 3 || tries === 4, `${tries} tries`); // PostgreSQL stops one of them, or sometimes both
});

test('one broken row does not stop the other timers', async () => {
  const [bad, good] = [await makeBlock(pool), await makeBlock(pool)];
  const [stuck, late] = [await book(bad), await book(good)];
  for (const id of [stuck, late]) { await pool.query(`UPDATE bookings SET status = 'out' WHERE id = $1`, [id]); await ageBooking(pool, id, 31); }
  await pool.query(`CREATE FUNCTION break_one() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.id = ${stuck} THEN RAISE 'broken row'; END IF; RETURN NEW; END $$`);
  await pool.query('CREATE TRIGGER break_one BEFORE UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION break_one()');
  const errors = [];
  try {
    await tick(pool, (error) => errors.push(error.message));
  } finally {
    await pool.query('DROP TRIGGER break_one ON bookings');
  }
  assert.deepEqual([...new Set(errors)], ['broken row']);
  assert.equal((await row(pool, 'bookings', late)).status, 'late');
  assert.equal((await row(pool, 'bookings', stuck)).status, 'out');
});
