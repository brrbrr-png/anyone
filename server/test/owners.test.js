// What happens when an owner says no, changes their mind, is blocked, or says nothing.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { blockPerson } from '../src/admin.js';
import { alertsFor } from '../src/alerts.js';
import { bookAhead, codeFor, handOver, helperFellThrough } from '../src/bookings.js';
import { home } from '../src/home.js';
import { bookableItems, removeItem, setBookable } from '../src/items.js';
import { tick } from '../src/worker.js';
import { ageBooking, code, makeBlock, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret';
let pool, stop;
before(async () => ({ pool, stop } = await startDatabase()));
after(() => stop());

const at = (from, to) => ({ from: soon(from), to: soon(to) });
const byType = async (b, person, from, to) => (await bookAhead(pool, person.id, { typeId: b.type.id, ...at(from, to) })).bookingId;
const exact = async (b, person, unit, from, to) => (await bookAhead(pool, person.id, { itemId: b.items[unit].id, ...at(from, to) })).bookingId;
const booking = (id) => row(pool, 'bookings', id);
const currentOwner = async (id) => (await pool.query('SELECT i.owner_id FROM bookings b JOIN items i ON i.id = b.item_id WHERE b.id = $1', [id])).rows[0].owner_id;
const refuse = async (id) => { const userId = await currentOwner(id); await helperFellThrough(pool, { bookingId: id, userId }); return userId; };
const events = async (id, what) => (await pool.query('SELECT * FROM events WHERE booking_id = $1 AND what = $2 ORDER BY id', [id, what])).rows;
const askOf = async (person) => (await pool.query('SELECT * FROM asks WHERE asker_id = $1 ORDER BY id DESC LIMIT 1', [person.id])).rows[0];
const asked = async (ask) => (await pool.query('SELECT user_id FROM pings WHERE ask_id = $1', [ask.id])).rows.map((p) => p.user_id);

test('an owner says "I can\'t" days ahead: the booking is kept and moves to another owner', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await byType(b, b.asha, 60 * 48, 60 * 49);
  const refused = await refuse(id);
  assert.equal((await booking(id)).status, 'held');
  await tick(pool);
  assert.equal((await booking(id)).status, 'held');
  assert.notEqual(await currentOwner(id), refused);
});

test('an owner who said no never gets that booking back, also not with another unit', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  await b.addItem(b.owners[0]);
  await b.addItem(b.owners[1]);
  const id = await byType(b, b.asha, 60, 120);
  const first = await refuse(id);
  await tick(pool);
  const second = await refuse(id);
  assert.notEqual(second, first);
  await tick(pool);
  await pool.query('UPDATE bookings SET repair_at = now() WHERE id = $1', [id]);
  await tick(pool);
  assert.equal(await currentOwner(id), second, 'nobody is left, so it stays where it is and waits');
  assert.equal((await booking(id)).status, 'held');
});

test('nobody else has one: the borrower hears it once, and the search at the start skips the owner who said no', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  await setBookable(pool, b.owners[1].id, { itemId: b.items[1].id, bookable: false }); // can be asked, but not booked
  const id = await byType(b, b.asha, 60, 120);
  const refused = await refuse(id);
  for (let i = 0; i < 3; i++) {
    await tick(pool);
    await pool.query('UPDATE bookings SET repair_at = now() WHERE id = $1', [id]);
  }
  const told = await events(id, 'still_looking');
  assert.equal(told.length, 1);
  assert.deepEqual((await alertsFor(pool, told[0])).map((a) => a.userId), [b.asha.id]);
  await ageBooking(pool, id, 61);
  await tick(pool);
  assert.equal((await booking(id)).status, 'released');
  assert.deepEqual(await asked(await askOf(b.asha)), [b.owners[1].id]);
  assert.equal(refused, b.owners[0].id);
});

test('Ravi moved to help Asha, and his new owner says no: Ravi moves again', async () => {
  const b = await makeBlock(pool, { helpers: 3 });
  const [ravi, late] = [await b.addUser('ravi'), await b.addUser('late')];
  const loan = await exact(b, late, 0, 0, 30);
  await handOver(pool, SECRET, { bookingId: loan, userId: b.owners[0].id, code: codeFor(SECRET, loan) });
  await exact(b, await b.addUser('meera'), 2, 125, 180);
  const [asha, ravis] = [await exact(b, b.asha, 0, 60, 180), await exact(b, ravi, 1, 60, 120)];
  await pool.query('UPDATE bookings SET any_unit = true WHERE id = ANY($1)', [[asha, ravis]]);
  await ageBooking(pool, loan, 31);
  await tick(pool);
  assert.equal(await currentOwner(ravis), b.owners[2].id);
  const spare = await b.addUser('spare');
  await b.addItem(spare);
  await refuse(ravis);
  await tick(pool);
  assert.equal((await booking(ravis)).status, 'held');
  assert.equal(await currentOwner(ravis), spare.id);
});

test('a refused unit is still fine for someone else, so two people can swap', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const ravi = await b.addUser('ravi');
  const [asha, ravis] = [await byType(b, b.asha, 60, 120), await byType(b, ravi, 60, 120)];
  const [a, r] = [await currentOwner(asha), await currentOwner(ravis)];
  await refuse(asha);
  await tick(pool);
  assert.deepEqual([await currentOwner(asha), await currentOwner(ravis)], [r, a]);
});

test('after the start, "Not answering" gives another unit and a fresh pickup time', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await byType(b, b.asha, 0, 120);
  await ageBooking(pool, id, 9);
  const silent = await currentOwner(id);
  await helperFellThrough(pool, { bookingId: id, userId: b.asha.id });
  await tick(pool);
  const moved = await booking(id);
  assert.equal(moved.status, 'held');
  assert.notEqual(await currentOwner(id), silent);
  assert.ok(moved.collect_by > soon(9), 'ten minutes from now, not from the old start');
  const [event] = await events(id, 'moved');
  assert.match((await alertsFor(pool, event))[0].body, /Pick it up by/);
});

test('after "I can\'t" the owner cannot hand it over, does not see it, and tapping twice is harmless', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const id = await byType(b, b.asha, 0, 60);
  const owner = b.owners[0];
  await refuse(id);
  await refuse(id);
  await assert.rejects(handOver(pool, SECRET, { bookingId: id, userId: owner.id, code: codeFor(SECRET, id) }), code('CANNOT_HAND_OVER'));
  assert.deepEqual((await home(pool, SECRET, owner)).lending, []);
  const [mine] = (await home(pool, SECRET, b.asha)).borrowing;
  assert.deepEqual([mine.looking, mine.code], [true, null]);
});

test('an exact item that is refused: released at once, and the borrower learns what to do', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await exact(b, b.asha, 0, 60, 120);
  await refuse(id);
  assert.equal((await booking(id)).status, 'released');
  const [event] = await events(id, 'released');
  const alert = (await alertsFor(pool, event)).find((a) => a.userId === b.asha.id);
  assert.match(alert.body, /any other/);
});

test('an owner is blocked: type bookings move to someone else, also if the block and the planner cross', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await byType(b, b.asha, 60 * 24, 60 * 25);
  const blocked = await currentOwner(id);
  await blockPerson(pool, { userId: blocked, adminId: b.admin.id });
  await tick(pool);
  assert.equal((await booking(id)).status, 'held');
  assert.notEqual(await currentOwner(id), blocked);

  // The planner picked an owner in the same moment as the admin blocked them.
  await pool.query('UPDATE users SET blocked = true WHERE id = $1', [await currentOwner(id)]);
  const rest = await b.addUser('rest');
  await b.addItem(rest);
  await tick(pool);
  assert.equal(await currentOwner(id), rest.id);
});

test('switching off "bookable" stops new bookings and keeps the old ones', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const id = await byType(b, b.asha, 60, 120);
  const off = { itemId: b.items[0].id, bookable: false };
  await assert.rejects(setBookable(pool, b.asha.id, off), code('NOT_FOUND'));
  await setBookable(pool, b.owners[0].id, off);
  await tick(pool);
  assert.equal((await booking(id)).status, 'held');
  assert.equal(await currentOwner(id), b.owners[0].id);
  assert.deepEqual(await bookableItems(pool, b.asha), []);
  await assert.rejects(byType(b, b.asha, 200, 260), code('NOT_BOOKABLE'));
});

test('an item can be removed after "I can\'t", but not while someone counts on it', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const id = await byType(b, b.asha, 60, 120);
  await assert.rejects(removeItem(pool, b.owners[0].id, b.items[0].id), code('ITEM_BUSY'));
  await refuse(id);
  await removeItem(pool, b.owners[0].id, b.items[0].id);
  assert.equal((await booking(id)).status, 'held');
});

test('one reminder to both people about 30 minutes before, and silence changes nothing', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await byType(b, b.asha, 60, 120);
  const owner = await currentOwner(id);
  await tick(pool);
  assert.equal((await events(id, 'starts_soon')).length, 0);
  await ageBooking(pool, id, 31);
  await tick(pool);
  await tick(pool);
  const sent = await events(id, 'starts_soon');
  assert.equal(sent.length, 1);
  assert.deepEqual((await alertsFor(pool, sent[0])).map((a) => a.userId).sort(), [b.asha.id, owner].sort());
  assert.equal(await currentOwner(id), owner);

  const soonBooked = await byType(b, await b.addUser('hurry'), 10, 40);
  await tick(pool);
  assert.equal((await events(soonBooked, 'starts_soon')).length, 0, 'they booked it a moment ago');
});

test('refusing and handing over at the same moment: exactly one of them wins', async () => {
  for (let i = 0; i < 10; i++) {
    const b = await makeBlock(pool, { helpers: 1 });
    const id = await byType(b, b.asha, 0, 60);
    const userId = b.owners[0].id;
    const results = await Promise.allSettled([
      helperFellThrough(pool, { bookingId: id, userId }),
      handOver(pool, SECRET, { bookingId: id, userId, code: codeFor(SECRET, id) }),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  }
});

test('an item removed at the moment it is booked: the booking is refused', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const owner = await pool.connect();
  try {
    await owner.query('BEGIN');
    await owner.query('UPDATE items SET active = false WHERE id = $1', [b.items[0].id]);
    const booked = assert.rejects(exact(b, b.asha, 0, 60, 120), code('NOT_BOOKABLE'));
    await new Promise((r) => setTimeout(r, 100));
    await owner.query('COMMIT');
    await booked;
  } finally {
    owner.release();
  }
});

test('refusals, blocks, bookings and repairs all at once: no clash, and nobody keeps an owner who is out', async () => {
  const known = ['ALREADY_BOOKED', 'NOT_BOOKABLE', 'TOO_LATE', 'NOT_YOURS', 'ITEM_BUSY'];
  let moved = 0;
  for (let round = 0; round < 12; round++) {
    const b = await makeBlock(pool, { helpers: 6 });
    const people = await Promise.all(Array.from({ length: 6 }, (_, i) => b.addUser(`p${i}`)));
    const ids = [];
    for (const p of people.slice(0, 4)) ids.push(await byType(b, p, 60, 120));
    const owners = await Promise.all(ids.map(currentOwner));
    const problems = [];
    const ticks = () => Array.from({ length: 3 }, () => tick(pool, (e) => problems.push(e)));
    const results = await Promise.allSettled([
      ...ids.slice(0, 2).map((bookingId, i) => helperFellThrough(pool, { bookingId, userId: owners[i] })),
      blockPerson(pool, { userId: owners[2], adminId: b.admin.id }),
      ...ticks(), byType(b, people[4], 60, 120), byType(b, people[5], 90, 150),
      removeItem(pool, b.owners[5].id, b.items[5].id),
    ]);
    for (const r of results) if (r.status === 'rejected') assert.ok(known.includes(r.reason.code), r.reason.stack);
    await pool.query('UPDATE bookings SET repair_at = now() WHERE id = ANY($1)', [ids]);
    await Promise.all(ticks());
    assert.deepEqual(problems, []);
    const { rows } = await pool.query(
      `SELECT b.id, i.active, u.blocked, EXISTS (SELECT 1 FROM refusals WHERE booking_id = b.id AND owner_id = u.id) AS refused,
         EXISTS (SELECT 1 FROM events WHERE booking_id = b.id AND what = 'still_looking') AS told, b.moves
       FROM bookings b JOIN items i ON i.id = b.item_id JOIN users u ON u.id = i.owner_id WHERE b.id = ANY($1) AND b.status = 'held'`, [ids]);
    assert.equal(rows.length, 4, 'nobody lost their booking');
    for (const k of rows) assert.ok(k.told || (k.active && !k.blocked && !k.refused), `booking ${k.id} was forgotten`);
    moved += rows.reduce((sum, k) => sum + k.moves, 0);
    assert.equal((await pool.query(
      `SELECT 1 FROM bookings a JOIN bookings c ON a.item_id = c.item_id AND a.id < c.id AND a.during && c.during
       WHERE a.status IN ('held', 'out', 'late') AND c.status IN ('held', 'out', 'late')`)).rowCount, 0);
  }
  assert.ok(moved >= 12, `only ${moved} moves`);
});
