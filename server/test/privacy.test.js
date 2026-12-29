// Who learns a name, and when. And what a locked phone or an admin shows about a private item.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { adminOverview } from '../src/admin.js';
import { alertsFor } from '../src/alerts.js';
import { acceptAsk, createAsk } from '../src/asks.js';
import { bookAhead, codeFor, confirmBooking, handOver, helperFellThrough, reportProblem, saysReturned, settleBooking } from '../src/bookings.js';
import { home } from '../src/home.js';
import { bookableItems } from '../src/items.js';
import { tick } from '../src/worker.js';
import { ageBooking, everyoneAgrees, makeBlock, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret';
let pool, stop;
before(async () => ({ pool, stop } = await startDatabase()));
after(() => stop());

const see = async (person) => home(pool, SECRET, await row(pool, 'users', person.id));
const allAlerts = async (column, id) => {
  const { rows } = await pool.query(`SELECT * FROM events WHERE ${column} = $1 ORDER BY id`, [id]);
  return (await Promise.all(rows.map((event) => alertsFor(pool, event)))).flat();
};

test('a booking for later shows no names before the yes, and both names after it', async () => {
  const b = await makeBlock(pool), [owner] = b.owners;
  const { bookingId } = await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(60), to: soon(120) });
  const [mine] = (await see(b.asha)).borrowing, [theirs] = (await see(owner)).lending;
  for (const seen of [mine, theirs]) assert.deepEqual([seen.person, seen.personId, seen.room], [null, null, null]);
  assert.doesNotMatch(JSON.stringify(await allAlerts('booking_id', bookingId)), /asha|helper/);

  await confirmBooking(pool, { bookingId, userId: owner.id });
  assert.deepEqual([(await see(b.asha)).borrowing[0].person, (await see(owner)).lending[0].person], ['helper0', 'asha']);
});

test('a plan asks people without names, and they see each other when everyone said yes', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const { bookingId } = await bookAhead(pool, b.asha.id, { typeId: b.type.id, from: soon(60), to: soon(120) });
  const first = (await row(pool, 'bookings', bookingId)).item_id, old = b.owners[b.items.findIndex((i) => i.id === first)], next = b.owners.find((o) => o !== old);
  await helperFellThrough(pool, { bookingId, userId: old.id });
  await tick(pool);
  const asked = [(await see(b.asha)).plans, (await see(next)).plans];
  assert.deepEqual(asked.map((plans) => plans.length), [1, 1]);
  const { rows: [event] } = await pool.query(`SELECT * FROM events WHERE booking_id = $1 AND what = 'plan_asked'`, [bookingId]);
  assert.doesNotMatch(JSON.stringify([asked, await alertsFor(pool, event)]), /asha|helper\d/);
  await everyoneAgrees(pool);
  assert.equal((await see(b.asha)).borrowing[0].person, next.name);
});

test('the list of items to book never says who owns them', async () => {
  const b = await makeBlock(pool);
  const [item] = await bookableItems(pool, await row(pool, 'users', b.asha.id));
  assert.equal(item.id, b.items[0].id);
  assert.doesNotMatch(JSON.stringify(item), /helper0|owner/);
});

test('a private item is never named: not in any alert of the whole loan, and not for the admin', async () => {
  const b = await makeBlock(pool), [owner] = b.owners;
  await pool.query('UPDATE item_types SET discreet = true WHERE id = $1', [b.type.id]);
  await pool.query('UPDATE users SET discreet_helper = true WHERE id = $1', [owner.id]);
  await pool.query(`UPDATE items SET model = 'Secret model', note = 'Secret words' WHERE id = $1`, [b.items[0].id]);
  const { id: askId } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  const { bookingId } = await acceptAsk(pool, { askId, userId: owner.id });
  const secret = new RegExp(`${b.type.name}|Secret`), unnamed = async () => {
    const alerts = [...await allAlerts('booking_id', bookingId), ...await allAlerts('ask_id', askId)];
    assert.doesNotMatch(JSON.stringify([alerts, await adminOverview(pool, b.admin.id)]), secret);
    return alerts;
  };
  await unnamed();
  await handOver(pool, SECRET, { bookingId, userId: owner.id, code: codeFor(SECRET, bookingId) });
  await ageBooking(pool, bookingId, 50);
  await tick(pool); // "please return it soon"
  await ageBooking(pool, bookingId, 20);
  await tick(pool); // late
  const during = await unnamed();
  await saysReturned(pool, { bookingId, userId: b.asha.id });
  await reportProblem(pool, { bookingId, userId: owner.id, note: 'Not back' });
  assert.equal((await adminOverview(pool, b.admin.id)).bookings[0].item, 'Private item');
  await settleBooking(pool, { bookingId, adminId: b.admin.id, outcome: 'lost', note: 'Gone' });
  const titles = [...during, ...await unnamed()].map((a) => a.title);
  for (const title of ['Please return the item soon', 'The item is late', 'Do you have the item back?']) assert.ok(titles.includes(title), title);
  assert.equal((await adminOverview(pool, b.admin.id)).stopped[0].lost, 'Private item');
  assert.equal((await see(b.asha)).past[0].item, b.type.name, 'in the app itself, the two people still see what it is');
});
