// Problems that an independent review found, so that they don't come back.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { reportPerson } from '../src/admin.js';
import { alertsFor } from '../src/alerts.js';
import { acceptAsk, createAsk } from '../src/asks.js';
import { answerHandover, bookAhead, codeFor, gotItBack, handOver, reportProblem, saysReturned, stillMeeting } from '../src/bookings.js';
import { home } from '../src/home.js';
import { suggestType } from '../src/items.js';
import { tick } from '../src/worker.js';
import { ageBooking, code, makeBlock, ownerSaysYes, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret', MINUTE = 60_000;
let pool, stop;
before(async () => ({ pool, stop } = await startDatabase()));
after(() => stop());

const status = async (id) => (await row(pool, 'bookings', id)).status;
const see = async (person) => home(pool, SECRET, await row(pool, 'users', person.id));
const pickUp = (id, owner) => handOver(pool, SECRET, { bookingId: id, userId: owner.id, code: codeFor(SECRET, id) });
const minutesLeft = async (id) => (await pool.query('SELECT extract(epoch FROM upper(during) - now()) / 60 AS left FROM bookings WHERE id = $1', [id])).rows[0].left;
const about = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.2, `${actual} is not about ${expected}`);

async function matched(minutes = 60) {
  const b = await makeBlock(pool), [owner] = b.owners;
  const { id } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes });
  const { bookingId } = await acceptAsk(pool, { askId: id, userId: owner.id });
  return { b, owner, bookingId };
}
const wait = async (id, minutes = 11) => { await ageBooking(pool, id, minutes); await tick(pool); };

// ---------- "Not yet, we still meet" ----------

test('still on the way: the pickup continues for 10 minutes, once for each person', async () => {
  const { b, owner, bookingId } = await matched();
  const more = (person) => stillMeeting(pool, { bookingId, userId: person.id });
  await assert.rejects(more(owner), code('TOO_LATE')); // nobody asked yet
  await wait(bookingId);
  await answerHandover(pool, { bookingId, userId: b.asha.id, yes: false });
  await more(owner);
  const [mine] = (await see(owner)).lending;
  assert.deepEqual([mine.handoverAsked, mine.myHandover, mine.waitedMore], [false, null, true]);
  about((mine.collectBy - Date.now()) / MINUTE, 10);
  assert.equal((await see(b.asha)).borrowing[0].myHandover, null); // the old "no" does not count any more

  await wait(bookingId);
  await assert.rejects(more(owner), code('ALREADY_SENT'));
  await assert.rejects(more(await b.addUser('stranger')), code('NOT_YOURS'));
  await more(b.asha);
  await wait(bookingId);
  await wait(bookingId);
  assert.equal(await status(bookingId), 'released');
});

test('after "I gave it", the borrower cannot ask for more time', async () => {
  const { b, owner, bookingId } = await matched();
  await wait(bookingId);
  await answerHandover(pool, { bookingId, userId: owner.id, yes: true });
  await assert.rejects(stillMeeting(pool, { bookingId, userId: b.asha.id }), code('ANSWER_FIRST'));
});

// ---------- The next borrower ----------

// Asha has the item until a second ago, and Meera has it from then on.
async function backToBack() {
  const b = await makeBlock(pool), [owner] = b.owners, meera = await b.addUser('meera'), middle = soon(60);
  const book = async (person, from, to) => ownerSaysYes(pool, (await bookAhead(pool, person.id, { itemId: b.items[0].id, from, to })).bookingId);
  const first = await book(b.asha, soon(0), middle), next = await book(meera, middle, soon(120));
  await pickUp(first, owner);
  await pool.query(`UPDATE bookings SET during = tstzrange(lower(during) - interval '1 hour 1 second', upper(during) - interval '1 hour 1 second') WHERE id = $1`, [first]);
  await pool.query(`UPDATE bookings SET during = tstzrange(lower(during) - interval '1 hour 1 second', upper(during) - interval '1 hour 1 second'),
    collect_by = collect_by - interval '1 hour 1 second' WHERE id = $1`, [next]);
  await tick(pool);
  return { b, owner, meera, first, next };
}

test('an item that is a moment late: the next borrower keeps the booking, and gets it when it is back', async () => {
  const { owner, meera, first, next } = await backToBack();
  assert.deepEqual([await status(first), await status(next)], ['late', 'held']);
  assert.equal((await see(meera)).borrowing[0].looking, true);
  await assert.rejects(pickUp(next, owner), code('STILL_OUT'));
  await gotItBack(pool, { bookingId: first, userId: owner.id });
  assert.equal((await see(meera)).borrowing[0].looking, false);
  await pickUp(next, owner);
  assert.equal(await status(next), 'out');
});

test('it is not back after the pickup time, also when the last borrower says so: a new search starts', async () => {
  const { b, meera, first, next } = await backToBack();
  await saysReturned(pool, { bookingId: first, userId: b.asha.id });
  await ageBooking(pool, first, 11);
  await wait(next);
  assert.equal(await status(next), 'released');
  assert.equal((await see(meera)).ask.status, 'open');
});

test('there is a problem with the last loan: no reason to wait', async () => {
  const { b, owner, next, first } = await backToBack();
  await reportProblem(pool, { bookingId: first, userId: owner.id, note: 'It is broken' });
  await tick(pool);
  assert.equal(await status(next), 'released');
});

// ---------- The time of a loan ----------

test('a request for 30 minutes gives 30 minutes from the pickup', async () => {
  const { owner, bookingId } = await matched(30);
  await ageBooking(pool, bookingId, 9);
  await pickUp(bookingId, owner);
  about(await minutesLeft(bookingId), 30);
  await tick(pool);
  assert.equal(await status(bookingId), 'out');
});

test('also when the pickup is after the first end, and without the code', async () => {
  const { b, bookingId } = await matched(5);
  await wait(bookingId);
  await answerHandover(pool, { bookingId, userId: b.asha.id, yes: true });
  about(await minutesLeft(bookingId), 5);
});

test('the loan stops where the next booking starts, and a booking for later keeps its time', async () => {
  const { b, owner, bookingId } = await matched(30);
  const later = await bookAhead(pool, (await b.addUser('ravi')).id, { itemId: b.items[0].id, from: soon(35), to: soon(65) });
  await ageBooking(pool, bookingId, 9);
  await pickUp(bookingId, owner);
  about(await minutesLeft(bookingId), 30); // 35 minutes are free
  assert.equal(await status(later.bookingId), 'held');

  const two = await matched(30);
  await bookAhead(pool, (await two.b.addUser('ravi')).id, { itemId: two.b.items[0].id, from: soon(31), to: soon(65) });
  await pool.query(`UPDATE bookings SET during = tstzrange(lower(during) - interval '9 minutes', upper(during) - interval '9 minutes') WHERE id = $1`, [two.bookingId]);
  await pool.query(`UPDATE bookings SET during = tstzrange(lower(during) - interval '5 minutes', upper(during)) WHERE item_id = $1 AND id <> $2`, [two.b.items[0].id, two.bookingId]);
  await pickUp(two.bookingId, two.owner);
  about(await minutesLeft(two.bookingId), 26);

  const ahead = await makeBlock(pool), { bookingId: planned } = await bookAhead(pool, ahead.asha.id, { itemId: ahead.items[0].id, from: soon(0), to: soon(60) });
  await ownerSaysYes(pool, planned);
  await ageBooking(pool, planned, 5);
  await pickUp(planned, ahead.owners[0]);
  about(await minutesLeft(planned), 55);
});

// ---------- Admins ----------

const lastEvent = async (what) => (await pool.query('SELECT * FROM events WHERE what = $1 ORDER BY id DESC LIMIT 1', [what])).rows[0];
const toAdmin = async (what, admin) => (await alertsFor(pool, await lastEvent(what))).filter((a) => a.userId === admin.id);

test('a problem and a report alert the admin of that campus, without names, and the bell counts them', async () => {
  const { b, owner, bookingId } = await matched(), other = await makeBlock(pool);
  assert.deepEqual((await see(b.admin)).admin, { problems: 0, reports: 0, items: 0 });
  await pickUp(bookingId, owner);
  await reportProblem(pool, { bookingId, userId: owner.id, note: 'It is broken' });
  await reportPerson(pool, { reporterId: owner.id, reportedId: b.asha.id, reason: 'Rude' });
  await suggestType(pool, await row(pool, 'users', b.asha.id), { name: `Tent ${bookingId}`, group: 'sports', sure: true });
  assert.deepEqual((await see(b.admin)).admin, { problems: 1, reports: 1, items: 1 });
  assert.deepEqual((await see(other.admin)).admin, { problems: 0, reports: 0, items: 0 });
  assert.equal((await see(owner)).admin, null);
  for (const what of ['disputed', 'reported']) {
    const [alert, ...more] = await toAdmin(what, b.admin);
    assert.ok(alert && !more.length);
    assert.doesNotMatch(`${alert.title} ${alert.body}`, new RegExp(`asha|helper|${b.type.name}`));
    assert.equal((await toAdmin(what, other.admin)).length, 0);
  }
});
