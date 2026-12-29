// Descriptions, models and meeting places, and what happens after a missed pickup, "I returned it" and a lost item.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { adminOverview, allowPerson, reportAsk } from '../src/admin.js';
import { alertsFor } from '../src/alerts.js';
import { acceptAsk, createAsk } from '../src/asks.js';
import { bookAhead, codeFor, confirmBooking, gotItBack, handOver, reportProblem, saysReturned, settleBooking } from '../src/bookings.js';
import { upgradeSchema } from '../src/db.js';
import { home } from '../src/home.js';
import { addItem, changeItem } from '../src/items.js';
import { tick } from '../src/worker.js';
import { ageBooking, code, makeBlock, missPickup, pingsOf, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret-test-secret';
let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop());

const see = async (person) => home(pool, SECRET, await row(pool, 'users', person.id));
const lastAlerts = async (column, id, what) => {
  const { rows: [event] } = await pool.query(`SELECT * FROM events WHERE ${column} = $1 AND what = $2 ORDER BY id DESC LIMIT 1`, [id, what]);
  return alertsFor(pool, event);
};
// Asha asks, the first helper says yes, and hands the item over.
async function lend(b, details = {}) {
  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, ...details });
  const { bookingId } = await acceptAsk(pool, { askId, userId: b.owners[0].id });
  await handOver(pool, SECRET, { bookingId, userId: b.owners[0].id, code: codeFor(SECRET, bookingId) });
  return bookingId;
}

test('the description and the place go with the request: to the helper, the alert, and the booking', async () => {
  const b = await makeBlock(pool), owner = b.owners[0];
  const { id: askId } = await createAsk(pool, b.asha.id,
    { typeId: b.type.id, minutes: 60, note: 'It must solve matrices', place: 'Library, main door' });

  const [incoming] = (await see(owner)).incoming;
  assert.deepEqual([incoming.note, incoming.place], ['It must solve matrices', 'Library, main door']);
  const [alert] = await lastAlerts('ask_id', askId, 'round');
  assert.match(alert.title, /^At the Library\? Someone needs/);
  assert.match(alert.body, /“It must solve matrices”/);

  await acceptAsk(pool, { askId, userId: owner.id });
  const [lending] = (await see(owner)).lending;
  assert.deepEqual([lending.note, lending.place], ['It must solve matrices', 'Library, main door']);
});

test('nobody sees the name of the asker before a yes', async () => {
  const b = await makeBlock(pool), owner = b.owners[0];
  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, note: 'Please' });
  const before = await see(owner);
  assert.ok(!JSON.stringify([before.incoming, await lastAlerts('ask_id', askId, 'round')]).includes('asha'));
  await acceptAsk(pool, { askId, userId: owner.id });
  assert.equal((await see(owner)).lending[0].person, 'asha');
});

test('the helper can choose another place, and the borrower then sees the description of the item', async () => {
  const b = await makeBlock(pool), owner = b.owners[0];
  await changeItem(pool, owner.id, { itemId: b.items[0].id, note: 'Black, with a cover' });
  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, place: 'Library' });
  await acceptAsk(pool, { askId, userId: owner.id, place: 'Canteen' });
  const [mine] = (await see(b.asha)).borrowing;
  assert.deepEqual([mine.place, mine.itemNote], ['Canteen', 'Black, with a cover']);
  const alert = (await lastAlerts('ask_id', askId, 'accepted')).find((a) => a.userId === b.asha.id);
  assert.match(alert.body, /Meet at: Canteen\. “Black, with a cover”/);
});

test('a private request shows no item, place or description on a locked phone', async () => {
  const b = await makeBlock(pool);
  await pool.query('UPDATE item_types SET discreet = true WHERE id = $1', [b.type.id]);
  await pool.query('UPDATE users SET discreet_helper = true WHERE id = $1', [b.owners[0].id]);
  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, note: 'secret words', place: 'Library' });
  const [alert] = await lastAlerts('ask_id', askId, 'round');
  assert.doesNotMatch(`${alert.title} ${alert.body}`, new RegExp(`secret|Library|${b.type.name}`));
});

test('a model is a filter: only that model, or an item without a model, is asked', async () => {
  const b = await makeBlock(pool, { helpers: 3 });
  await changeItem(pool, b.owners[0].id, { itemId: b.items[0].id, model: 'Casio A' });
  await changeItem(pool, b.owners[1].id, { itemId: b.items[1].id, model: 'Casio B' });
  const { id, asked } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, model: 'casio a' });
  assert.deepEqual(asked.sort(), [b.owners[0].id, b.owners[2].id].sort());
  // Someone with several items gives the one with the right model.
  const right = await addItem(pool, b.owners[2].id, { typeId: b.type.id, model: 'Casio A', bookable: false });
  const { bookingId } = await acceptAsk(pool, { askId: id, userId: b.owners[2].id });
  assert.equal((await row(pool, 'bookings', bookingId)).item_id, right.id);
});

test('a booking keeps its description, and the owner can move the meeting place', async () => {
  const b = await makeBlock(pool), owner = b.owners[0];
  await changeItem(pool, owner.id, { itemId: b.items[0].id, note: 'Works well' });
  const { bookingId } = await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(300), to: soon(360), note: 'For an exam', place: 'Library' });
  assert.equal((await see(b.asha)).borrowing[0].itemNote, ''); // not before the yes
  const [alert] = await lastAlerts('booking_id', bookingId, 'booked');
  assert.match(alert.body, /Meet at: Library\. “For an exam”/);
  await confirmBooking(pool, { bookingId, userId: owner.id, place: 'Main gate' });
  const [mine] = (await see(b.asha)).borrowing;
  assert.deepEqual([mine.place, mine.itemNote], ['Main gate', 'Works well']);
});

test('the database refuses a description of more than 80 characters', async () => {
  const b = await makeBlock(pool);
  await assert.rejects(createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, note: 'x'.repeat(81) }), code('23514'));
});

test('after a missed pickup the app asks the others, but only once', async () => {
  const b = await makeBlock(pool, { helpers: 3 });
  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  const miss = async (helper) => {
    const { bookingId } = await acceptAsk(pool, { askId, userId: helper.id });
    await missPickup(pool, bookingId);
    assert.equal((await row(pool, 'bookings', bookingId)).status, 'released');
  };
  await miss(b.owners[0]);
  assert.equal((await row(pool, 'asks', askId)).status, 'open');
  const pings = await pingsOf(pool, askId);
  assert.equal(pings[b.owners[0].id], 'yes'); // not blamed, and not asked again
  assert.equal(pings[b.owners[1].id], 'waiting');
  await miss(b.owners[1]);
  assert.equal((await row(pool, 'asks', askId)).status, 'matched');
});

test('"I returned it" lets the borrower ask again, and the owner still decides', async () => {
  const b = await makeBlock(pool, { helpers: 2 }), bookingId = await lend(b);
  await ageBooking(pool, bookingId, 61);
  await tick(pool);
  const again = () => createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  await assert.rejects(again(), code('RETURN_FIRST'));
  await assert.rejects(saysReturned(pool, { bookingId, userId: b.owners[0].id }), code('NOT_YOURS'));
  await saysReturned(pool, { bookingId, userId: b.asha.id });
  await saysReturned(pool, { bookingId, userId: b.asha.id }); // a second tap does nothing
  assert.equal((await lastAlerts('booking_id', bookingId, 'says_returned'))[0].userId, b.owners[0].id);

  // The item itself is not free until the owner agrees, so only the other helper is asked.
  assert.deepEqual((await again()).asked, [b.owners[1].id]);
  await gotItBack(pool, { bookingId, userId: b.owners[0].id });
  assert.equal((await row(pool, 'bookings', bookingId)).status, 'returned');
});

test('the owner can disagree with "I returned it"; without an answer the loan closes after a day', async () => {
  const angry = await makeBlock(pool), quiet = await makeBlock(pool);
  const [first, second] = [await lend(angry), await lend(quiet)];
  await saysReturned(pool, { bookingId: first, userId: angry.asha.id });
  await saysReturned(pool, { bookingId: second, userId: quiet.asha.id });
  await reportProblem(pool, { bookingId: first, userId: angry.owners[0].id, note: 'I do not have it' });
  await tick(pool);
  assert.equal((await row(pool, 'bookings', second)).status, 'out');
  await pool.query(`UPDATE bookings SET claimed_back_at = claimed_back_at - interval '25 hours' WHERE id = ANY($1)`, [[first, second]]);
  await tick(pool);
  assert.equal((await row(pool, 'bookings', first)).status, 'disputed');
  assert.equal((await row(pool, 'bookings', second)).status, 'returned');
});

test('after a lost item the borrower must wait for an admin', async () => {
  const b = await makeBlock(pool, { helpers: 2 }), bookingId = await lend(b);
  await settleBooking(pool, { bookingId, adminId: b.admin.id, outcome: 'lost', note: 'Not found' });
  const again = () => createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  await assert.rejects(again(), code('LOST_ITEM'));
  assert.deepEqual((await adminOverview(pool, b.admin.id)).stopped.map((p) => [p.id, p.lost]), [[b.asha.id, b.type.name]]);
  await assert.rejects(allowPerson(pool, { userId: b.asha.id, adminId: b.owners[0].id }), code('ADMIN_ONLY'));
  await allowPerson(pool, { userId: b.asha.id, adminId: b.admin.id });
  assert.equal((await again()).status, 'open');
});

test('people on the campus can report a request without learning who wrote it, people from outside cannot', async () => {
  const b = await makeBlock(pool), { asha: stranger } = await makeBlock(pool);
  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, note: 'rude words' });
  assert.equal(await reportAsk(pool, { askId, reporterId: b.owners[0].id, reason: 'Rude' }), undefined);
  await assert.rejects(reportAsk(pool, { askId, reporterId: stranger.id, reason: 'Rude' }), code('NOT_ASKED'));
  assert.equal((await adminOverview(pool, b.admin.id)).reports[0].reported, 'asha');
});

test('an older database gets the new columns, and running the upgrade again does no harm', async () => {
  const b = await makeBlock(pool);
  await pool.query('ALTER TABLE asks DROP COLUMN note, DROP COLUMN place, DROP COLUMN model');
  await upgradeSchema(pool);
  await upgradeSchema(pool);
  assert.equal((await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, note: 'Hello' })).status, 'open');
});

test('an item that people keep: no time in the alert, and nothing to return', async () => {
  const b = await makeBlock(pool), owner = b.owners[0];
  await pool.query('UPDATE item_types SET consumable = true WHERE id = $1', [b.type.id]);
  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 120 });
  assert.equal((await lastAlerts('ask_id', askId, 'round'))[0].body, 'Now.');
  assert.equal((await see(owner)).incoming[0].consumable, true);
  assert.equal((await see(b.asha)).ask.consumable, true);

  const { bookingId } = await acceptAsk(pool, { askId, userId: owner.id });
  await handOver(pool, SECRET, { bookingId, userId: owner.id, code: codeFor(SECRET, bookingId) });
  const { borrowing, past: [mine] } = await see(b.asha);
  assert.deepEqual([borrowing.length, mine.status, mine.keep], [0, 'returned', true]);
  await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 120 }); // they can ask again at once
});

test('the owner chooses that people can keep an item: it leaves their list, and nothing comes back', async () => {
  const b = await makeBlock(pool), owner = b.owners[0];
  const old = await addItem(pool, owner.id, { typeId: b.type.id, bookable: true, giveaway: true });
  assert.deepEqual([(await row(pool, 'items', old.id)).bookable, (await row(pool, 'items', old.id)).giveaway], [false, true]);

  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  assert.equal((await see(owner)).incoming[0].keep, true, 'they know it before they say yes');
  const { bookingId } = await acceptAsk(pool, { askId, userId: owner.id });
  assert.equal((await row(pool, 'bookings', bookingId)).item_id, old.id, 'the one to give away goes first');
  assert.match((await lastAlerts('booking_id', bookingId, 'accepted'))[0].body, /You can keep it/);
  await assert.rejects(changeItem(pool, owner.id, { itemId: old.id, giveaway: false }), code('ITEM_BUSY'));

  await handOver(pool, SECRET, { bookingId, userId: owner.id, code: codeFor(SECRET, bookingId) });
  assert.deepEqual([(await row(pool, 'bookings', bookingId)).status, (await row(pool, 'items', old.id)).active], ['returned', false]);

  // The other one is a normal loan.
  const { id: second } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  assert.equal((await see(owner)).incoming[0].keep, false);
  const { bookingId: loan } = await acceptAsk(pool, { askId: second, userId: owner.id });
  await handOver(pool, SECRET, { bookingId: loan, userId: owner.id, code: codeFor(SECRET, loan) });
  assert.equal((await row(pool, 'bookings', loan)).status, 'out');
});
