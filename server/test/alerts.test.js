import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { saveSubscription, sendDueAlerts } from '../src/alerts.js';
import { acceptAsk, createAsk } from '../src/asks.js';
import { bookAhead, helperFellThrough } from '../src/bookings.js';
import { code, makeBlock, soon, startDatabase } from './helpers.js';

let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop?.());

const keys = { p256dh: 'key', auth: 'auth' };
const phoneOf = (user) => `https://fcm.googleapis.com/fcm/send/${user.id}`;

// Sends everything that is due, and returns { [user id]: [titles] }.
async function sent(send = async () => {}) {
  const inbox = {};
  await sendDueAlerts(pool, async (phone, message) => {
    await send(phone);
    (inbox[phone.endpoint.split('/').at(-1)] ??= []).push(JSON.parse(message));
  });
  return inbox;
}

async function blockWithPhones(helpers) {
  const b = await makeBlock(pool, { helpers });
  for (const user of [b.asha, ...b.owners]) await saveSubscription(pool, user.id, { endpoint: phoneOf(user), keys });
  await sent();
  return b;
}

test('the people who are asked get an alert, then "Sorted" replaces it for everyone but the winner', async () => {
  const b = await blockWithPhones(3);
  const ask = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 120 });
  const first = await sent();
  assert.deepEqual(Object.keys(first).map(Number).sort(), [...ask.asked].sort());
  assert.match(first[ask.asked[0]][0].body, /2 hours/);

  await acceptAsk(pool, { askId: ask.id, userId: ask.asked[0] });
  const second = await sent();
  assert.match(second[b.asha.id][0].title, /said yes/);
  assert.equal(second[ask.asked[0]], undefined);
  assert.equal(second[ask.asked[1]][0].title, 'Sorted, thanks!');
  assert.equal(second[ask.asked[1]][0].tag, first[ask.asked[1]][0].tag, 'the same tag, so it replaces the question');
  assert.deepEqual(await sent(), {}, 'nobody is alerted twice');
});

test('a helper falls through: the borrower hears about it and willing people are asked again, once', async () => {
  const b = await blockWithPhones(3);
  const ask = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  const { bookingId } = await acceptAsk(pool, { askId: ask.id, userId: ask.asked[0] });
  await sent();
  await helperFellThrough(pool, { bookingId, userId: ask.asked[0] });
  const inbox = await sent();
  assert.ok(inbox[b.asha.id].some((m) => m.title === 'Looking for someone else'));
  assert.equal(inbox[ask.asked[1]].length, 1);
  assert.match(inbox[ask.asked[1]][0].title, /Can you lend/);
});

test('private items are not named on the lock screen', async () => {
  const b = await blockWithPhones(1);
  await pool.query('UPDATE item_types SET discreet = true WHERE id = $1', [b.type.id]);
  await pool.query('UPDATE users SET discreet_helper = true WHERE id = $1', [b.owners[0].id]);
  await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  const text = JSON.stringify(await sent());
  assert.match(text, /a private item/);
  assert.ok(!text.includes(b.type.name));
});

test('several servers never send the same alert twice', async () => {
  const b = await blockWithPhones(1);
  for (let i = 1; i <= 3; i++) await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(i * 100), to: soon(i * 100 + 60) });
  const all = await Promise.all(Array.from({ length: 5 }, () => sent()));
  assert.equal(all.flatMap((inbox) => inbox[b.owners[0].id] ?? []).length, 3);
});

test('a phone that turned alerts off is forgotten, other failures are kept', async () => {
  const b = await blockWithPhones(1);
  const failWith = (statusCode) => () => Promise.reject(Object.assign(new Error('failed'), { statusCode }));
  const phones = async () => (await pool.query('SELECT 1 FROM push_subscriptions WHERE user_id = $1', [b.owners[0].id])).rowCount;
  await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(100), to: soon(160) });
  await sent(failWith(500));
  assert.equal(await phones(), 1);
  await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(200), to: soon(260) });
  await sent(failWith(410));
  assert.equal(await phones(), 0);
});

test('our server can only be pointed at real alert services', async () => {
  const b = await makeBlock(pool);
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'nonsense', undefined])
    await assert.rejects(saveSubscription(pool, b.asha.id, { endpoint, keys }), code('BAD_INPUT'));
});
