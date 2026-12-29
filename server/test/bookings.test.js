import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { acceptAsk, createAsk } from '../src/asks.js';
import { bookAhead, cancelBooking, gotItBack, handOver, helperFellThrough, pickupCode, reportProblem, settleBooking } from '../src/bookings.js';
import { repeat, tick } from '../src/worker.js';
import { ageBooking, code, makeBlock, missPickup, ownerSaysYes, releaseTogether, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret';
let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop?.());

const status = async (id) => (await row(pool, 'bookings', id)).status;
const book = async (b, user, from, to, item = b.items[0]) => {
  const { bookingId } = await bookAhead(pool, user.id, { itemId: item.id, from: soon(from), to: soon(to) });
  await ownerSaysYes(pool, bookingId);
  return { bookingId };
};
const pickUp = async (b, bookingId, user) => handOver(pool, SECRET,
  { bookingId, userId: b.owners[0].id, code: await pickupCode(pool, SECRET, { bookingId, userId: user.id }) });

// Asha asks, the helper says yes.
async function borrowed(b) {
  const ask = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  return { ask, ...(await acceptAsk(pool, { askId: ask.id, userId: ask.asked[0] })) };
}

test('20 people book the same slot at the same moment: exactly one gets it', async () => {
  const b = await makeBlock(pool);
  const people = [];
  for (let i = 0; i < 20; i++) people.push(await b.addUser(`person${i}`));
  const results = await Promise.allSettled(people.map((p, i) => book(b, p, 60 + i, 120 + i)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'ALREADY_BOOKED'));
});

test('a clash suggests the next free time, and back-to-back bookings are fine', async () => {
  const b = await makeBlock(pool);
  const ravi = await b.addUser('ravi');
  const start = soon(60), middle = soon(120), end = soon(180);
  await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: start, to: middle });
  await assert.rejects(bookAhead(pool, ravi.id, { itemId: b.items[0].id, from: soon(90), to: soon(150) }), (error) => {
    assert.equal(error.code, 'ALREADY_BOOKED');
    assert.equal(error.details.nextFree.getTime(), middle.getTime());
    return true;
  });
  await bookAhead(pool, ravi.id, { itemId: b.items[0].id, from: middle, to: end });
});

test('an item that is booked soon is not lent out now', async () => {
  const b = await makeBlock(pool);
  await book(b, await b.addUser('ravi'), 30, 90);
  assert.equal((await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 })).asked.length, 0);
  assert.equal((await createAsk(pool, (await b.addUser('meera')).id, { typeId: b.type.id, minutes: 20 })).asked.length, 1);
});

test('booking rules: your own item, other blocks, private items, bad times and hoarding', async () => {
  const b = await makeBlock(pool, { helpers: 4 }), other = await makeBlock(pool);
  await assert.rejects(book(b, b.owners[0], 60, 120), code('YOUR_OWN'));
  await assert.rejects(book(b, other.asha, 60, 120), code('NOT_BOOKABLE'));
  await assert.rejects(book(b, b.asha, 120, 60), code('BAD_TIME'));
  await assert.rejects(book(b, b.asha, -30, 60), code('BAD_TIME'));
  await assert.rejects(bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: 'nonsense', to: soon(9) }), code('BAD_TIME'));
  const tries = await Promise.allSettled(b.items.map((item) => book(b, b.asha, 60, 120, item)));
  assert.equal(tries.filter((r) => r.status === 'fulfilled').length, 3);
  await pool.query('UPDATE item_types SET discreet = true WHERE id = $1', [b.type.id]);
  await assert.rejects(book(b, await b.addUser('ravi'), 300, 360), code('NOT_BOOKABLE'));
});

test('the normal path: ask, accept, code, return', async () => {
  const b = await makeBlock(pool);
  const { bookingId } = await borrowed(b);
  await assert.rejects(pickupCode(pool, SECRET, { bookingId, userId: b.owners[0].id }), code('NO_CODE'));
  assert.deepEqual(await pickUp(b, bookingId, b.asha), { handedOver: true });
  assert.equal(await status(bookingId), 'out');
  await assert.rejects(gotItBack(pool, { bookingId, userId: b.asha.id }), code('NOT_YOURS'));
  await gotItBack(pool, { bookingId, userId: b.owners[0].id });
  assert.equal(await status(bookingId), 'returned');
});

test('items that are given away have nothing to return', async () => {
  const b = await makeBlock(pool);
  await pool.query('UPDATE item_types SET consumable = true WHERE id = $1', [b.type.id]);
  const { bookingId } = await borrowed(b);
  await pickUp(b, bookingId, b.asha);
  assert.equal(await status(bookingId), 'returned');
});

test('12 wrong codes at once: only 5 tries count, then the pickup is released', async () => {
  const b = await makeBlock(pool);
  const { bookingId } = await borrowed(b);
  const real = await pickupCode(pool, SECRET, { bookingId, userId: b.asha.id });
  const wrong = real === '0000' ? '1111' : '0000';
  const tries = await Promise.allSettled(Array.from({ length: 12 }, () =>
    handOver(pool, SECRET, { bookingId, userId: b.owners[0].id, code: wrong })));
  assert.deepEqual(tries.filter((t) => t.value).map((t) => t.value.attemptsLeft).sort(), [0, 1, 2, 3, 4]);
  assert.equal(await status(bookingId), 'released');
});

test('nobody recorded the pickup in 10 minutes: the item is free again and nobody is blamed', async () => {
  const b = await makeBlock(pool);
  const ravi = await b.addUser('ravi');
  for (let i = 0; i < 4; i++) {
    const { bookingId } = await book(b, b.asha, 0, 60);
    await tick(pool);
    assert.equal(await status(bookingId), 'held');
    await ageBooking(pool, bookingId, 11);
    await assert.rejects(pickUp(b, bookingId, b.asha), code('CANNOT_HAND_OVER'));
    await missPickup(pool, bookingId);
    assert.equal(await status(bookingId), 'released');
  }
  await book(b, ravi, 0, 40);
});

test('an item that is late or in dispute cannot be booked', async () => {
  const b = await makeBlock(pool);
  const ravi = await b.addUser('ravi');
  const { bookingId } = await book(b, b.asha, 0, 60);
  await pickUp(b, bookingId, b.asha);
  await ageBooking(pool, bookingId, 65);
  await assert.rejects(book(b, ravi, 120, 180), code('NOT_BACK'), 'even before the worker has noticed');
  await tick(pool);
  await assert.rejects(book(b, ravi, 120, 180), code('NOT_BACK'));
  await reportProblem(pool, { bookingId, userId: b.owners[0].id, note: 'Still not back' });
  await assert.rejects(book(b, ravi, 120, 180), code('NOT_BACK'));
  await settleBooking(pool, { bookingId, adminId: b.admin.id, outcome: 'returned', note: 'Found it' });
  await book(b, ravi, 120, 180);
});

test('one reminder is sent shortly before the return time', async () => {
  const b = await makeBlock(pool);
  const { bookingId } = await book(b, b.asha, 0, 60);
  await pickUp(b, bookingId, b.asha);
  const reminders = async () => (await pool.query(`SELECT 1 FROM events WHERE booking_id = $1 AND what = 'due_soon'`, [bookingId])).rowCount;
  await tick(pool);
  assert.equal(await reminders(), 0);
  await ageBooking(pool, bookingId, 50);
  await tick(pool);
  await tick(pool);
  assert.equal(await reminders(), 1);
});

test('late item: the borrower cannot borrow more, and the next person gets a new search', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const ravi = await b.addUser('ravi');
  const { bookingId: first } = await book(b, b.asha, 0, 60);
  await pickUp(b, first, b.asha);
  const { bookingId: second } = await book(b, ravi, 61, 121);
  await ageBooking(pool, first, 65);
  await tick(pool);
  assert.equal(await status(first), 'late');
  assert.equal(await status(second), 'held', 'not their turn yet, so only warned');
  const { rowCount: warned } = await pool.query(`SELECT 1 FROM events WHERE booking_id = $1 AND what = 'at_risk'`, [second]);
  assert.equal(warned, 1);
  await assert.rejects(createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 30 }), code('RETURN_FIRST'));

  // Time moves on for both bookings, past the second one's pickup limit too.
  await ageBooking(pool, first, 75);
  await ageBooking(pool, second, 75);
  await tick(pool);
  assert.equal(await status(second), 'released', 'the booking is given up');
  const { rows: [ask] } = await pool.query('SELECT * FROM asks WHERE asker_id = $1', [ravi.id]);
  assert.equal(ask.status, 'open');
  await gotItBack(pool, { bookingId: first, userId: b.owners[0].id });
  await cancelBooking(pool, await book(b, b.asha, 200, 260).then((r) => ({ bookingId: r.bookingId, userId: b.asha.id })));
});

test('an item still out cannot be handed to the next person', async () => {
  const b = await makeBlock(pool);
  const ravi = await b.addUser('ravi');
  const { bookingId: first } = await book(b, b.asha, 0, 60);
  await pickUp(b, first, b.asha);
  const { bookingId: second } = await book(b, ravi, 61, 121);
  await ageBooking(pool, first, 65);
  await ageBooking(pool, second, 65);
  await assert.rejects(pickUp(b, second, ravi), code('STILL_OUT'));
});

test('backing out of a booking that already started looks for another item', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const { bookingId } = await book(b, b.asha, 0, 60);
  await helperFellThrough(pool, { bookingId, userId: b.owners[0].id });
  const { rows: [ask] } = await pool.query('SELECT * FROM asks WHERE asker_id = $1', [b.asha.id]);
  assert.equal(ask.status, 'open');
});

test('disputes: only this block\'s admin can settle them, and a lost item is retired', async () => {
  const b = await makeBlock(pool), other = await makeBlock(pool);
  const { bookingId } = await borrowed(b);
  await pickUp(b, bookingId, b.asha);
  await reportProblem(pool, { bookingId, userId: b.owners[0].id, note: 'Screen is cracked' });
  const settle = (admin) => settleBooking(pool, { bookingId, adminId: admin.id, outcome: 'lost', note: 'Asha will replace it' });
  await assert.rejects(settle(b.asha), code('ADMIN_ONLY'));
  await assert.rejects(settle(other.admin), code('ADMIN_ONLY'));
  await settle(b.admin);
  assert.equal((await row(pool, 'items', b.items[0].id)).active, false);
});

test('pickup and cancel at the same moment never both succeed', async () => {
  for (let i = 0; i < 10; i++) {
    const b = await makeBlock(pool);
    const { bookingId } = await borrowed(b);
    const pickup = await pickupCode(pool, SECRET, { bookingId, userId: b.asha.id });
    const results = await Promise.allSettled([
      handOver(pool, SECRET, { bookingId, userId: b.owners[0].id, code: pickup }), cancelBooking(pool, { bookingId, userId: b.asha.id })]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  }
});

test('pickup and release at the same moment never both succeed', async () => {
  for (let i = 0; i < 6; i++) {
    const b = await makeBlock(pool);
    const { bookingId } = await borrowed(b);
    const pickup = await pickupCode(pool, SECRET, { bookingId, userId: b.asha.id });
    const actions = [() => handOver(pool, SECRET, { bookingId, userId: b.owners[0].id, code: pickup }),
      () => helperFellThrough(pool, { bookingId, userId: b.asha.id })];
    const results = await releaseTogether(pool, 'bookings', bookingId, i % 2 ? actions : actions.reverse());
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  }
});

test('several workers at once do each job only once', async () => {
  const b = await makeBlock(pool, { helpers: 8 });
  const ids = [];
  for (const item of b.items) {
    const { bookingId } = await book(b, await b.addUser(`person${item.id}`), 0, 60, item);
    await ageBooking(pool, bookingId, 11);
    ids.push(bookingId);
  }
  for (const what of ['handover_asked', 'released']) {
    await Promise.all(Array.from({ length: 5 }, () => tick(pool)));
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM events WHERE what = $2 AND booking_id = ANY($1)', [ids, what]);
    assert.equal(rows[0].n, 8);
    for (const id of ids) await ageBooking(pool, id, 11);
  }
});

test('the worker runs by itself and stops cleanly', async () => {
  const b = await makeBlock(pool);
  const { bookingId } = await book(b, b.asha, 0, 60);
  await ageBooking(pool, bookingId, 11);
  const asked = async () => (await row(pool, 'bookings', bookingId)).handover_asked;
  const stopWorker = repeat(() => tick(pool), { every: 20 });
  for (let i = 0; i < 100 && !await asked(); i++) await new Promise((r) => setTimeout(r, 20));
  await stopWorker();
  assert.equal(await asked(), true);
});
