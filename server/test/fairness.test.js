// Two people never meet again after a report, no admin decides about themselves, and the demo gives owners time to answer.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { adminOverview, adminRelease, allowPerson, dismissReport, reportAsk, reportPerson } from '../src/admin.js';
import { acceptAsk, answerOffer, createAsk, openRequests, seeAsk } from '../src/asks.js';
import { bookAhead, codeFor, confirmBooking, handOver, helperFellThrough, reportProblem, settleBooking } from '../src/bookings.js';
import { home } from '../src/home.js';
import { bookableItems } from '../src/items.js';
import { tick } from '../src/worker.js';
import { code, makeBlock, ownerSaysYes, pingsOf, questions, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret';
let pool, stop;
before(async () => ({ pool, stop } = await startDatabase()));
after(() => stop());

const user = (person) => row(pool, 'users', person.id);
const see = async (person) => home(pool, SECRET, await user(person));
const ask = (b, person = b.asha) => createAsk(pool, person.id, { typeId: b.type.id, minutes: 60 });
// A report that an admin already closed. It must count as much as an open one.
const reported = async (from, about, status = 'dismissed') => pool.query(
  `INSERT INTO reports (reporter_id, reported_id, reason, status) VALUES ($1, $2, 'Was rude', $3)`, [from.id, about.id, status]);

for (const way of ['the borrower reported the owner', 'the owner reported the borrower']) test(`${way}: no request, no offer, no booking`, async () => {
  const b = await makeBlock(pool, { helpers: 2 }), [bad, good] = b.owners;
  await reported(...(way.startsWith('the borrower') ? [b.asha, bad] : [bad, b.asha]));
  const { id, asked } = await ask(b);
  assert.deepEqual(asked, [good.id]);
  assert.deepEqual(await openRequests(pool, await user(bad)), []);
  assert.equal((await see(bad)).openRequests, 0);
  await assert.rejects(seeAsk(pool, { askId: id, userId: bad.id }), code('NOT_ASKED'));
  await assert.rejects(acceptAsk(pool, { askId: id, userId: bad.id }), code('TOO_LATE'));

  assert.deepEqual((await bookableItems(pool, await user(b.asha))).map((i) => i.id), [b.items[1].id]);
  const later = { from: soon(300), to: soon(360) };
  await assert.rejects(bookAhead(pool, b.asha.id, { itemId: b.items[0].id, ...later }), code('NOT_BOOKABLE'));
  const { bookingId } = await bookAhead(pool, b.asha.id, { typeId: b.type.id, ...later });
  assert.equal((await row(pool, 'bookings', bookingId)).item_id, b.items[1].id);
  await assert.rejects(bookAhead(pool, b.asha.id, { typeId: b.type.id, ...later }), code('ALREADY_BOOKED')); // the other one is not offered
  // For everyone else, nothing changes.
  assert.equal((await ask(b, await b.addUser('ravi'))).asked.length, 2);
});

test('a helper who reports the request they were asked about cannot be matched by it any more', async () => {
  const b = await makeBlock(pool, { helpers: 2 }), { id, asked: [first, second] } = await ask(b);
  await reportAsk(pool, { askId: id, reporterId: first, reason: 'Rude' });
  assert.equal((await see({ id: first })).incoming.length, 0);
  await assert.rejects(acceptAsk(pool, { askId: id, userId: first }), code('TOO_LATE'));
  assert.ok((await acceptAsk(pool, { askId: id, userId: second })).accepted);
  // The second helper falls through. The one who reported is not asked again.
  const { rows: [{ id: bookingId }] } = await pool.query('SELECT id FROM bookings WHERE ask_id = $1', [id]);
  await helperFellThrough(pool, { bookingId, userId: second });
  assert.notEqual((await pingsOf(pool, id))[first], 'waiting');
});

test('an offer from someone whom the borrower reported disappears, and cannot be taken', async () => {
  const b = await makeBlock(pool), fake = await b.addUser('fake'), { id } = await ask(b);
  assert.ok((await acceptAsk(pool, { askId: id, userId: fake.id })).offered);
  assert.equal((await see(b.asha)).ask.offers.length, 1);
  await reportPerson(pool, { reporterId: b.asha.id, reportedId: fake.id, reason: 'Fake' });
  assert.equal((await see(b.asha)).ask.offers.length, 0);
  await assert.rejects(answerOffer(pool, { askId: id, userId: b.asha.id, helperId: fake.id, yes: true }), code('TOO_LATE'));
});

test('a plan never brings the two together', async () => {
  const b = await makeBlock(pool, { helpers: 3 }), [old, bad, good] = b.owners;
  const { bookingId } = await bookAhead(pool, b.asha.id, { typeId: b.type.id, from: soon(60), to: soon(120) });
  await pool.query('UPDATE bookings SET item_id = $2 WHERE id = $1', [bookingId, b.items[0].id]);
  await ownerSaysYes(pool, bookingId);
  await reported(b.asha, bad);
  await helperFellThrough(pool, { bookingId, userId: old.id });
  await tick(pool);
  assert.deepEqual((await questions(pool)).filter((q) => q.bookingId === bookingId && q.role === 'owner').map((q) => q.userId), [good.id]);
});

test('an admin cannot decide a loan, a report or a block of their own. Another admin can', async () => {
  const b = await makeBlock(pool), [owner] = b.owners, second = await b.addUser('second', 'admin'), admin = b.admin;
  const { id: askId } = await ask(b, admin);
  const { bookingId } = await acceptAsk(pool, { askId, userId: owner.id });
  await assert.rejects(adminRelease(pool, { bookingId, adminId: admin.id, note: 'x' }), code('OWN_CASE'));
  await handOver(pool, SECRET, { bookingId, userId: owner.id, code: codeFor(SECRET, bookingId) });
  await reportProblem(pool, { bookingId, userId: owner.id, note: 'Not back' });
  const { id: reportId } = await reportPerson(pool, { reporterId: owner.id, reportedId: admin.id, reason: 'Kept it' });

  const mine = await adminOverview(pool, admin.id), theirs = await adminOverview(pool, second.id);
  assert.deepEqual([mine.bookings[0].mine, mine.reports[0].mine, theirs.bookings[0].mine, theirs.reports[0].mine], [true, true, false, false]);
  // They see that there is a report about them, but not from whom. The other admin sees everything.
  assert.deepEqual([mine.reports[0].aboutMe, mine.reports[0].reporter, mine.reports[0].reason], [true, null, null]);
  assert.deepEqual([theirs.reports[0].aboutMe, theirs.reports[0].reporter, theirs.reports[0].reason], [false, owner.name, 'Kept it']);
  const settle = (adminId) => settleBooking(pool, { bookingId, adminId, outcome: 'lost', note: 'Gone' });
  await assert.rejects(settle(admin.id), code('OWN_CASE'));
  await assert.rejects(dismissReport(pool, { reportId, adminId: admin.id }), code('OWN_CASE'));
  await settle(second.id);
  await dismissReport(pool, { reportId, adminId: second.id });
  await assert.rejects(allowPerson(pool, { userId: admin.id, adminId: admin.id }), code('OWN_CASE'));
  await allowPerson(pool, { userId: admin.id, adminId: second.id });
});

test('with faster time, a booking that starts soon still waits for the answer of its owner', async () => {
  for (const speedup of [1, 4]) for (const start of [0, 3]) {
    const b = await makeBlock(pool, { speedup });
    const { bookingId } = await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(start), to: soon(60) });
    const { answer_by: answerBy, collect_by: collectBy } = await row(pool, 'bookings', bookingId);
    assert.ok(answerBy - collectBy < 1000, `speed ${speedup}, start in ${start}: the pickup time ends before the time to answer`);
    assert.ok(answerBy - Date.now() > 9.9 * 60_000 / speedup);
    await confirmBooking(pool, { bookingId, userId: b.owners[0].id });
  }
});
