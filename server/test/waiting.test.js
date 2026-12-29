// Requests that stay open, a late yes, quick messages, and changing the meeting place.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { alertsFor } from '../src/alerts.js';
import { acceptAsk, answerOffer, cancelAsk, createAsk, keepAsk, seeAsk } from '../src/asks.js';
import { answerPlace, bookAhead, codeFor, handOver, sendMessage, suggestPlace } from '../src/bookings.js';
import { home } from '../src/home.js';
import { tick } from '../src/worker.js';
import { ageAsk, ageBooking, code, makeBlock, missPickup, pingsOf, releaseTogether, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret-test-secret';
let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop());

const see = async (person) => home(pool, SECRET, await row(pool, 'users', person.id));
const alerts = async (what) => {
  const { rows: [event] } = await pool.query('SELECT * FROM events WHERE what = $1 ORDER BY id DESC LIMIT 1', [what]);
  return alertsFor(pool, event);
};
// Moves a waiting request into the past.
const age = (askId, minutes) => pool.query(
  `UPDATE asks SET quiet_since = quiet_since - make_interval(mins => $2), quiet_until = quiet_until - make_interval(mins => $2),
     next_round_at = next_round_at - make_interval(mins => $2) WHERE id = $1`, [askId, minutes]);
// Asha asked, and nobody answered. The request is quiet now.
async function quietAsk(b) {
  const { id } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, place: 'Library' });
  await ageAsk(pool, id, 121);
  await tick(pool);
  assert.ok((await row(pool, 'asks', id)).quiet_since);
  return id;
}
async function late(b) {
  const id = await quietAsk(b);
  await age(id, 60);
  return id;
}
const yes = (askId, person, place) => acceptAsk(pool, { askId, userId: person.id, place });
const reply = (b, askId, helper, answer = true) => answerOffer(pool, { askId, userId: b.asha.id, helperId: helper.id, yes: answer });

test('a yes just after the search ended is still a booking at once', async () => {
  const b = await makeBlock(pool);
  assert.equal((await yes(await quietAsk(b), b.owners[0])).accepted, true);
});

test('a yes an hour later is an offer: the borrower decides, and only then is there a booking', async () => {
  const b = await makeBlock(pool), [owner] = b.owners, askId = await late(b);
  assert.deepEqual(await yes(askId, owner, 'Canteen'), { accepted: false, offered: true });
  assert.equal((await see(owner)).lending.length, 0);
  assert.deepEqual((await see(b.asha)).ask.offers, [{ helperId: owner.id, person: owner.name, place: 'Canteen' }]);
  assert.deepEqual((await alerts('offered')).map((a) => a.userId), [b.asha.id]);

  const { bookingId } = await reply(b, askId, owner);
  assert.equal((await row(pool, 'bookings', bookingId)).place, 'Canteen');
  assert.match((await alerts('offer_taken')).find((a) => a.userId === owner.id).title, /still needs it/);
});

test('two late offers, and the borrower takes both at the same moment: one booking', async () => {
  const b = await makeBlock(pool, { helpers: 2 }), askId = await late(b);
  for (const owner of b.owners) await yes(askId, owner);
  const results = await releaseTogether(pool, 'asks', askId, b.owners.map((o) => () => reply(b, askId, o)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await pool.query('SELECT 1 FROM bookings WHERE ask_id = $1', [askId])).rowCount, 1);
  assert.deepEqual(Object.values(await pingsOf(pool, askId)).sort(), ['too_late', 'yes']);
  assert.equal((await alerts('offer_taken')).filter((a) => a.title === 'Sorted, thanks!').length, 1);
});

test('nobody can answer an offer for someone else, or take one that was not made', async () => {
  const b = await makeBlock(pool), [owner] = b.owners, askId = await late(b);
  await assert.rejects(reply(b, askId, owner), code('TOO_LATE'));
  await yes(askId, owner);
  await assert.rejects(answerOffer(pool, { askId, userId: owner.id, helperId: owner.id, yes: true }), code('NOT_YOURS'));
});

test('an offer that is refused or not answered ends, and the helper hears about it', async () => {
  const b = await makeBlock(pool, { helpers: 2 }), askId = await late(b), [first, second] = b.owners;
  await yes(askId, first);
  await reply(b, askId, first, false);
  assert.deepEqual((await alerts('offer_refused')).map((a) => a.userId), [first.id]);
  await yes(askId, second);
  await pool.query(`UPDATE pings SET offer_at = now() - interval '16 minutes' WHERE ask_id = $1 AND status = 'offered'`, [askId]);
  await tick(pool);
  assert.deepEqual((await alerts('offer_ended')).map((a) => a.userId), [second.id]);
  assert.equal((await row(pool, 'asks', askId)).status, 'open', 'the request itself goes on');
});

test('after two hours we ask the borrower first, and end the request only without an answer', async () => {
  const b = await makeBlock(pool), askId = await quietAsk(b);
  await age(askId, 121);
  await tick(pool);
  assert.equal((await see(b.asha)).ask.stillAsked, true);
  assert.match((await alerts('still_need'))[0].title, /Do you still need/);

  await keepAsk(pool, { askId, userId: b.asha.id });
  await tick(pool);
  assert.deepEqual([(await see(b.asha)).ask.stillAsked, (await see(b.asha)).ask.status], [false, 'open']);

  await age(askId, 121);
  await tick(pool);
  await age(askId, 31);
  await tick(pool);
  assert.equal((await row(pool, 'asks', askId)).status, 'expired');
});

test('the request ended without an item: a helper can still offer. After a cancel or another yes they cannot', async () => {
  const b = await makeBlock(pool), [owner] = b.owners, askId = await quietAsk(b);
  await age(askId, 121);
  await tick(pool);
  await age(askId, 31);
  await tick(pool);
  assert.equal((await seeAsk(pool, { askId, userId: owner.id })).openToOffers, true);
  assert.equal((await yes(askId, owner)).offered, true);
  assert.ok((await reply(b, askId, owner)).bookingId);

  const c = await makeBlock(pool), second = await late(c);
  await cancelAsk(pool, { askId: second, userId: c.asha.id });
  assert.deepEqual(await yes(second, c.owners[0]), { accepted: false, reason: 'cancelled' });
  await assert.rejects(seeAsk(pool, { askId: second, userId: b.asha.id }), code('NOT_ASKED'));
});

// ---------- Finding each other ----------

async function meeting() {
  const b = await makeBlock(pool), [owner] = b.owners;
  const { id } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, place: 'Library' });
  const { bookingId } = await yes(id, owner);
  return { b, owner, bookingId, booking: () => row(pool, 'bookings', bookingId) };
}

test('quick messages: the other person gets them, each one works once, and "late" gives 10 minutes more', async () => {
  const { b, owner, bookingId, booking } = await meeting(), before = (await booking()).collect_by;
  const say = (person, kind) => sendMessage(pool, { bookingId, userId: person.id, kind });
  await say(b.asha, 'late');
  assert.equal((await booking()).collect_by - before, 600_000);
  assert.deepEqual((await alerts('message')).map((a) => [a.userId, a.title]), [[owner.id, 'asha: I am 10 minutes late']]);
  const chat = async (person, side) => (await see(person))[side][0].chat.filter((m) => m.what !== 'out').map((m) => [m.mine ? 'me' : 'them', m.what, m.text]);
  assert.deepEqual(await chat(owner, 'lending'), [['them', 'message', 'I am 10 minutes late']]);
  assert.deepEqual(await chat(b.asha, 'borrowing'), [['me', 'message', 'I am 10 minutes late']], 'I also see what I sent');
  await assert.rejects(say(b.asha, 'late'), code('ALREADY_SENT'));
  await assert.rejects(say(b.asha, 'constructor'), code('BAD_INPUT'));
  await assert.rejects(say(await b.addUser('stranger'), 'here'), code('NOT_YOURS'));
  await assert.rejects(say(b.asha, 'returning'), code('TOO_EARLY'));

  await handOver(pool, SECRET, { bookingId, userId: owner.id, code: codeFor(SECRET, bookingId) });
  await say(b.asha, 'returning');
  assert.deepEqual(await chat(owner, 'lending'), [['them', 'message', 'I am 10 minutes late'], ['them', 'message', 'I am coming to return it']], 'the chat goes on after the pickup');
  await assert.rejects(say(owner, 'here'), code('TOO_EARLY'));
});

test('another meeting place: the old one stays until the other person agrees', async () => {
  const { b, owner, bookingId, booking } = await meeting();
  const suggest = (person, place) => suggestPlace(pool, { bookingId, userId: person.id, place });
  const answer = (person, place, agreed) => answerPlace(pool, { bookingId, userId: person.id, place, yes: agreed });
  await suggest(owner, 'Canteen');
  assert.equal((await booking()).place, 'Library');
  await assert.rejects(answer(owner, 'Canteen', true), code('TOO_LATE'), 'nobody agrees with themselves');
  await suggest(b.asha, 'Main gate'); // she has a better idea, which replaces the first one
  await assert.rejects(answer(b.asha, 'Canteen', true), code('TOO_LATE'));
  await answer(owner, 'Main gate', true);
  assert.deepEqual([(await booking()).place, (await booking()).new_place], ['Main gate', null]);
  await suggest(owner, 'Main lab');
  await answer(b.asha, 'Main lab', false);
  assert.equal((await booking()).place, 'Main gate');
  await suggest(owner, 'Canteen');
  await assert.rejects(suggest(owner, 'Library'), code('TOO_MANY'));
});

test('nothing can be sent before the owner says yes, or after the booking is closed', async () => {
  const b = await makeBlock(pool);
  const { bookingId } = await bookAhead(pool, b.asha.id, { typeId: b.type.id, from: soon(60), to: soon(120) });
  await assert.rejects(suggestPlace(pool, { bookingId, userId: b.asha.id, place: 'Canteen' }), code('TOO_LATE'));
  const { bookingId: second, b: c } = await meeting();
  await missPickup(pool, second);
  await assert.rejects(sendMessage(pool, { bookingId: second, userId: c.asha.id, kind: 'here' }), code('TOO_LATE'));
});
