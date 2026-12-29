// Clothes and private items that not everyone can use, the colours to choose from, and what two people write to each other.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { addAllItemTypes } from '../db/item-types.js';
import { adminOverview, blockPerson, dismissReport, reportPerson } from '../src/admin.js';
import { alertsFor } from '../src/alerts.js';
import { acceptAsk, createAsk, openRequests, seeAsk } from '../src/asks.js';
import { bookAhead, cancelBooking, codeFor, gotItBack, handOver, reportProblem, sendMessage, settleBooking } from '../src/bookings.js';
import { home } from '../src/home.js';
import { addItem, bookableItems, itemTypes, suggestType } from '../src/items.js';
import { fits } from '../src/planner.js';
import { MESSAGES_A_MINUTE } from '../src/rules.js';
import { code, makeBlock, pingsOf, row, soon, startDatabase } from './helpers.js';

const SECRET = 'a-secret-only-for-tests';
let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); await addAllItemTypes(pool); });
after(() => stop());

const typeOf = async (name) => (await pool.query('SELECT * FROM item_types WHERE name = $1 AND block_id IS NULL', [name])).rows[0];
const see = async (person) => home(pool, SECRET, await row(pool, 'users', person.id));

// Asha and Meera are women, Ravi and Kabir are men, and everyone is on the same campus.
async function campus() {
  const b = await makeBlock(pool);
  const person = async (name, gender) => {
    const { id } = await b.addUser(name);
    return (await pool.query('UPDATE users SET gender = $2, discreet_helper = true WHERE id = $1 RETURNING *', [id, gender])).rows[0];
  };
  return { ...b, asha: await person('asha1', 'female'), meera: await person('meera', 'female'), ravi: await person('ravi', 'male'), kabir: await person('kabir', 'male') };
}
const names = async (person) => (await itemTypes(pool, person)).map((t) => t.name);

test('only women see sarees and sanitary pads, and everyone sees the other clothes', async () => {
  const { asha, ravi } = await campus(), hers = await names(asha), his = await names(ravi);
  for (const item of ['Saree', 'Sanitary pad']) { assert.ok(hers.includes(item)); assert.ok(!his.includes(item)); }
  for (const item of ['Kurta', 'Blazer', 'Formal shirt', 'Formal shoes']) { assert.ok(hers.includes(item)); assert.ok(his.includes(item)); }
  const saree = await typeOf('Saree');
  await assert.rejects(addItem(pool, ravi.id, { typeId: saree.id, bookable: true }), code('BAD_INPUT'));
  await assert.rejects(suggestType(pool, ravi, { name: 'saree', group: 'clothing', sure: true }), code('NOT_FOR_YOU'));
  assert.ok(!(await names({ ...ravi, gender: null })).includes('Saree'), 'an old account without a gender sees only what is for everyone');
});

test('the usual colours come first in every list', async () => {
  for (const item of ['Blazer', 'Formal shirt', 'Kurta']) assert.deepEqual((await typeOf(item)).models.slice(0, 3), ['Black', 'Blue', 'White']);
  assert.deepEqual((await typeOf('Saree')).models.slice(0, 3), ['Black', 'White', 'Golden']);
  assert.equal((await typeOf('Scientific calculator')).models.length, 2);
  assert.deepEqual((await typeOf('Laptop charger')).models, ['Type-C', 'MacBook (magnetic)']);
});

test('for a blazer we ask only people of the same gender, in every way to ask', async () => {
  const { asha, meera, ravi, kabir } = await campus(), blazer = await typeOf('Blazer');
  const hers = await addItem(pool, meera.id, { typeId: blazer.id, model: 'Black', bookable: true });
  const his = await addItem(pool, kabir.id, { typeId: blazer.id, model: 'Black', bookable: true });
  const { id } = await createAsk(pool, ravi.id, { typeId: blazer.id, minutes: 60, model: 'Black' });
  assert.deepEqual(Object.keys(await pingsOf(pool, id)), [String(kabir.id)]);
  assert.equal((await openRequests(pool, asha)).length, 0);
  assert.equal((await openRequests(pool, kabir)).length, 1);
  await assert.rejects(seeAsk(pool, { askId: id, userId: asha.id }), code('NOT_ASKED'));
  await assert.rejects(acceptAsk(pool, { askId: id, userId: meera.id }), code('NOT_ASKED'));

  assert.deepEqual((await bookableItems(pool, asha)).filter((i) => i.typeId === blazer.id).map((i) => i.id), [hers.id]);
  await assert.rejects(bookAhead(pool, asha.id, { itemId: his.id, from: soon(60), to: soon(120) }), code('NOT_BOOKABLE'));
  const { bookingId } = await bookAhead(pool, asha.id, { typeId: blazer.id, from: soon(60), to: soon(120) });
  assert.equal((await row(pool, 'bookings', bookingId)).item_id, hers.id);
});

test('an iron can come from anyone, and the planner knows the rule too', async () => {
  const { asha, kabir } = await campus(), iron = await typeOf('Iron');
  await addItem(pool, kabir.id, { typeId: iron.id, bookable: true });
  const { asked } = await createAsk(pool, asha.id, { typeId: iron.id, minutes: 60 });
  assert.deepEqual(asked, [kabir.id]);
  const unit = { id: 1, owner: 9, model: '', audience: 'same', gender: 'male' }, booking = { unit: 2, borrower: 8, model: null, area: null, from: new Date() };
  assert.equal(fits({ ...booking, gender: 'male' }, unit), true);
  assert.equal(fits({ ...booking, gender: 'female' }, unit), false);
  assert.equal(fits({ ...booking, gender: null }, { ...unit, gender: null }), false);
});

// ---------- The chat ----------

async function loan() {
  const b = await makeBlock(pool), [owner] = b.owners;
  const { id } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, place: 'Library' });
  const { bookingId } = await acceptAsk(pool, { askId: id, userId: owner.id });
  const say = (person, text) => sendMessage(pool, { bookingId, userId: person.id, text });
  const pickUp = () => handOver(pool, SECRET, { bookingId, userId: owner.id, code: codeFor(SECRET, bookingId) });
  const left = async () => (await pool.query(`SELECT count(*)::int AS n FROM events WHERE booking_id = $1 AND what = 'message'`, [bookingId])).rows[0].n;
  return { b, owner, bookingId, say, pickUp, left };
}

test('both people write their own words from the yes until the return, and then the chat is deleted', async () => {
  const { b, owner, bookingId, say, pickUp, left } = await loan();
  await say(b.asha, 'Hi! I wear a red jacket');
  await say(owner, 'OK, I am at the door');
  await pickUp();
  await say(owner, 'Please keep it dry');
  const chat = (await see(b.asha)).borrowing[0].chat.map((m) => [m.what, m.text, m.mine]);
  assert.deepEqual(chat, [['message', 'Hi! I wear a red jacket', true], ['message', 'OK, I am at the door', false], ['out', null, false], ['message', 'Please keep it dry', false]]);
  await assert.rejects(say(await b.addUser('stranger'), 'hello'), code('NOT_YOURS'));

  await gotItBack(pool, { bookingId, userId: owner.id });
  assert.equal(await left(), 0);
  await assert.rejects(say(b.asha, 'Thanks!'), code('TOO_LATE'));
});

test('a deleted message leaves no copy in the waiting alerts, and a locked phone never shows words about a private item', async () => {
  const { b, owner, bookingId, say, left } = await loan();
  await say(b.asha, 'Where are you?');
  const { rows: [event] } = await pool.query(`SELECT * FROM events WHERE booking_id = $1 AND what = 'message'`, [bookingId]);
  assert.deepEqual((await alertsFor(pool, event)).map((a) => [a.userId, a.title, a.body]), [[owner.id, 'asha sent you a message', 'Where are you?']]);
  await pool.query(`INSERT INTO deliveries (event_id, user_id, endpoint, message) VALUES ($1, $2, 'https://x.example', '{"body":"Where are you?"}')`, [event.id, owner.id]);
  await pool.query('UPDATE item_types SET discreet = true WHERE id = $1', [b.type.id]);
  assert.doesNotMatch((await alertsFor(pool, event))[0].body, /Where/);
  await cancelBooking(pool, { bookingId, userId: b.asha.id });
  assert.equal(await left(), 0);
  assert.equal((await pool.query('SELECT 1 FROM deliveries WHERE event_id = $1', [event.id])).rowCount, 0);
});

test('nobody can flood the other person', async () => {
  const { b, owner, say } = await loan();
  for (let i = 0; i < MESSAGES_A_MINUTE; i++) await say(b.asha, `message ${i}`);
  await assert.rejects(say(b.asha, 'one more'), code('SLOW_DOWN'));
  await say(owner, 'the other person can still answer');
});

test('an admin reads a chat only after a report or a problem, and it goes when they decide', async () => {
  const { b, owner, bookingId, say, pickUp, left } = await loan();
  const story = async () => (await adminOverview(pool, b.admin.id)).bookings.find((x) => x.id === bookingId)?.history.filter((e) => e.what === 'message').map((e) => [e.who, e.note]);
  await say(owner, 'something rude');
  await pickUp();
  assert.deepEqual(await story(), [], 'a normal chat is private');
  const report = await reportPerson(pool, { reporterId: b.asha.id, reportedId: owner.id, reason: 'Rude' });
  assert.deepEqual(await story(), [['helper0', 'something rude']]);
  await gotItBack(pool, { bookingId, userId: owner.id });
  assert.equal(await left(), 1, 'it stays until an admin decides');
  assert.deepEqual((await adminOverview(pool, b.admin.id)).reports.find((r) => r.id === report.id).messages.map((m) => [m.who, m.text]), [['helper0', 'something rude']]);
  await dismissReport(pool, { reportId: report.id, adminId: b.admin.id });
  assert.equal(await left(), 0);
});

test('blocking the person, or settling the loan, ends the chat too', async () => {
  const one = await loan();
  await one.say(one.owner, 'something rude');
  await reportPerson(pool, { reporterId: one.b.asha.id, reportedId: one.owner.id, reason: 'Rude' });
  await one.pickUp();
  await gotItBack(pool, { bookingId: one.bookingId, userId: one.owner.id });
  await blockPerson(pool, { userId: one.owner.id, adminId: one.b.admin.id });
  assert.equal(await one.left(), 0);

  const two = await loan();
  await two.say(two.b.asha, 'It does not switch on');
  await two.pickUp();
  await reportProblem(pool, { bookingId: two.bookingId, userId: two.b.asha.id, note: 'Broken' });
  assert.equal((await adminOverview(pool, two.b.admin.id)).bookings[0].history.filter((e) => e.what === 'message').length, 1);
  await settleBooking(pool, { bookingId: two.bookingId, adminId: two.b.admin.id, outcome: 'returned', note: 'It came back' });
  assert.equal(await two.left(), 0);
});
