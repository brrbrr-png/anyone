import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { bookAhead, cancelBooking, codeFor, confirmBooking, gotItBack, handOver, settleBooking } from '../src/bookings.js';
import { alertsFor } from '../src/alerts.js';
import { acceptAsk, createAsk } from '../src/asks.js';
import { tick } from '../src/worker.js';
import { createPool } from '../src/db.js';
import { home } from '../src/home.js';
import { answerPlan } from '../src/plans.js';
import { ageBooking, agePlans, code, everyoneAgrees, makeBlock, ownerSaysYes, questions, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret';
let pool, stop;
before(async () => ({ pool, stop } = await startDatabase()));
after(() => stop());

const at = (from, to) => ({ from: soon(from), to: soon(to) });
const byType = (b, person, from, to) => bookAhead(pool, person.id, { typeId: b.type.id, ...at(from, to) });
const exact = (b, person, unit, from, to) => bookAhead(pool, person.id, { itemId: b.items[unit].id, ...at(from, to) });
const agreed = async (made) => { const { bookingId } = await made; await ownerSaysYes(pool, bookingId); return { bookingId }; };
const unitOf = async (id) => (await booking(id)).item_id;
const planOf = async (id) => (await pool.query('SELECT * FROM plans WHERE booking_id = $1 ORDER BY id DESC LIMIT 1', [id])).rows[0];
// The worker asks, and everyone says yes.
const settle = async () => { await tick(pool); await everyoneAgrees(pool); };
const booking = (id) => row(pool, 'bookings', id);
const history = async (id) => (await pool.query('SELECT what FROM events WHERE booking_id = $1 ORDER BY id', [id])).rows.map((e) => e.what);

// Puts bookings on exact units, all at once.
async function arrange(b, places) {
  await pool.query(`UPDATE bookings SET item_id = p.item FROM unnest($1::int[], $2::int[]) AS p(id, item) WHERE bookings.id = p.id`,
    [places.map(([id]) => id), places.map(([, unit]) => b.items[unit].id)]);
}

// Someone has unit 0 and is late with it.
async function lateLoan(b) {
  const late = await b.addUser('late');
  const { bookingId } = await agreed(exact(b, late, 0, 0, 30));
  await handOver(pool, SECRET, { bookingId, userId: b.owners[0].id, code: codeFor(SECRET, bookingId) });
  return { bookingId, makeLate: () => ageBooking(pool, bookingId, 31) };
}

// Asha is next on the late unit 0, and Ravi has unit 1 at the same time. Unit 2 is free long enough
// for Ravi, but not for Asha, because Meera has it later. So only a chain can help.
async function chain({ helpers = 3 } = {}) {
  const b = await makeBlock(pool, { helpers });
  const ravi = await b.addUser('ravi');
  const loan = await lateLoan(b);
  if (helpers > 2) await agreed(exact(b, await b.addUser('meera'), 2, 125, 180));
  const { bookingId: asha } = await agreed(byType(b, b.asha, 60, 180));
  const { bookingId: ravis } = await agreed(byType(b, ravi, 60, 120));
  await arrange(b, [[asha, 0], [ravis, 1]]);
  await loan.makeLate();
  return { b, ravi, loan, asha, ravis };
}

test('booking a type gives any free unit, and says when the next one is free', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const [ravi, meera] = [await b.addUser('ravi'), await b.addUser('meera')];
  const one = await booking((await byType(b, b.asha, 60, 120)).bookingId);
  const two = await booking((await byType(b, ravi, 60, 120)).bookingId);
  assert.notEqual(one.item_id, two.item_id);
  await assert.rejects(byType(b, meera, 60, 120), (error) => {
    assert.equal(error.code, 'ALREADY_BOOKED');
    assert.ok(Math.abs(error.details.nextFree - soon(120)) < 5000);
    return true;
  });
});

test('20 people book a type with 5 units at the same moment: 5 get one', async () => {
  const b = await makeBlock(pool, { helpers: 5 });
  const people = await Promise.all(Array.from({ length: 20 }, (_, i) => b.addUser(`p${i}`)));
  const results = await Promise.allSettled(people.map((p) => byType(b, p, 60, 120)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 5);
  assert.ok(results.every((r) => r.status === 'fulfilled' || r.reason.code === 'ALREADY_BOOKED'));
});

test('a late item: the next booking moves to a free unit', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const loan = await lateLoan(b);
  const { bookingId } = await byType(b, b.asha, 60, 120);
  await arrange(b, [[bookingId, 0]]);
  await loan.makeLate();
  await settle();
  const moved = await booking(bookingId);
  assert.equal(moved.item_id, b.items[1].id);
  assert.equal(moved.status, 'held');
  assert.ok((await history(bookingId)).includes('moved'));
});

test('a chain: Ravi moves to C, Asha gets B, and all the right people are told', async () => {
  const { b, ravi, asha, ravis } = await chain();
  await settle();
  assert.equal((await booking(asha)).item_id, b.items[1].id);
  assert.equal((await booking(ravis)).item_id, b.items[2].id);

  const { rows: events } = await pool.query(`SELECT * FROM events WHERE what = 'moved' AND booking_id = ANY($1) ORDER BY id`, [[asha, ravis]]);
  assert.equal(events.length, 2);
  const told = (await Promise.all(events.map((e) => alertsFor(pool, e)))).map((list) => list.map((a) => a.userId));
  assert.deepEqual(told.map((ids) => ids.sort()), [[b.asha.id, b.owners[1].id, b.owners[0].id].sort(), [ravi.id, b.owners[2].id, b.owners[1].id].sort()]);
});

test('no plan: nothing changes, and the old rescue still works at the start time', async () => {
  const { b, asha, ravis, loan } = await chain({ helpers: 2 });
  await settle();
  assert.equal((await booking(asha)).item_id, b.items[0].id);
  assert.equal((await booking(ravis)).item_id, b.items[1].id);
  await ageBooking(pool, asha, 61);
  await ageBooking(pool, ravis, 61);
  await ageBooking(pool, loan.bookingId, 61); // late for an hour, so there is no reason to wait
  await settle();
  assert.equal((await booking(asha)).status, 'released');
  const { rows: [ask] } = await pool.query('SELECT status FROM asks WHERE asker_id = $1', [b.asha.id]);
  assert.ok(ask, 'a new search was started');
});

test('no plan at first, but a unit becomes free: it tries again', async () => {
  const { b, asha, ravis, ravi } = await chain({ helpers: 2 });
  await settle();
  await cancelBooking(pool, { bookingId: ravis, userId: ravi.id });
  await pool.query(`UPDATE bookings SET repair_at = now() WHERE id = $1`, [asha]);
  await settle();
  assert.equal((await booking(asha)).item_id, b.items[1].id);
});

test('a failure halfway through a chain changes nothing, and does not stop the other jobs', async () => {
  const { b, asha, ravis } = await chain();
  const other = await makeBlock(pool, { helpers: 2 });
  const loan = await lateLoan(other);
  const { bookingId: fine } = await byType(other, other.asha, 60, 120);
  await arrange(other, [[fine, 0]]);
  await loan.makeLate();
  await pool.query(`CREATE FUNCTION fail_second() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.id = ${ravis} AND NEW.item_id <> OLD.item_id THEN RAISE 'power cut'; END IF; RETURN NEW; END $$`);
  await pool.query('CREATE TRIGGER fail_second BEFORE UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION fail_second()');
  try {
    await tick(pool);
    const errors = [];
    for (const { role, ...question } of await questions(pool)) await answerPlan(pool, { ...question, yes: true }).catch((e) => errors.push(e.message));
    assert.deepEqual(errors, ['power cut']);
  } finally {
    await pool.query('DROP TRIGGER fail_second ON bookings');
  }
  assert.equal((await booking(asha)).item_id, b.items[0].id);
  assert.equal((await booking(ravis)).item_id, b.items[1].id);
  assert.ok(!(await history(asha)).includes('moved'));
  assert.equal((await booking(fine)).item_id, other.items[1].id);
  await everyoneAgrees(pool); // the last answer was not saved either, so that person can simply tap again
  assert.equal((await booking(asha)).item_id, b.items[1].id);
});

test('an exact unit, a booking that starts soon, and one that already moved are left alone', async () => {
  for (const change of ['any_unit = false', "during = tstzrange(now() + interval '20 minutes', upper(during))", 'moves = 1']) {
    const { b, asha, ravis } = await chain();
    await pool.query(`UPDATE bookings SET ${change} WHERE id = $1`, [ravis]);
    await settle();
    assert.equal((await booking(ravis)).item_id, b.items[1].id, change);
    assert.equal((await booking(asha)).item_id, b.items[0].id);
  }
  const { b, asha } = await chain();
  await pool.query('UPDATE bookings SET any_unit = false WHERE id = $1', [asha]);
  await settle();
  assert.equal((await booking(asha)).item_id, b.items[0].id);
});

test('an item that is marked as lost: its next booking moves too', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const loan = await lateLoan(b);
  const { bookingId } = await byType(b, b.asha, 60, 120);
  await arrange(b, [[bookingId, 0]]);
  await settleBooking(pool, { bookingId: loan.bookingId, adminId: b.admin.id, outcome: 'lost', note: 'gone' });
  await settle();
  assert.equal((await booking(bookingId)).item_id, b.items[1].id);
});

// ---------- Asking first ----------

test('nothing moves until all four people said yes, and each of them sees their own question', async () => {
  const { b, ravi, asha, ravis } = await chain();
  await tick(pool);
  const waiting = await questions(pool);
  assert.deepEqual(waiting.map((q) => [q.bookingId, q.role, q.userId]), [
    [asha, 'borrower', b.asha.id], [asha, 'owner', b.owners[1].id], [ravis, 'borrower', ravi.id], [ravis, 'owner', b.owners[2].id]]);
  const seen = async (person) => (await home(pool, SECRET, person)).plans.map((p) => [p.bookingId, p.role, p.person, p.toHelpSomeone]); // no names before the yes
  assert.deepEqual(await seen(ravi), [[ravis, 'borrower', undefined, true]]);
  assert.deepEqual(await seen(b.owners[1]), [[asha, 'owner', undefined, false]]);
  assert.deepEqual(await seen(b.owners[0]), []);

  const { rows: [event] } = await pool.query(`SELECT * FROM events WHERE what = 'plan_asked' AND booking_id = $1`, [asha]);
  assert.deepEqual((await alertsFor(pool, event)).map((a) => a.userId), waiting.map((q) => q.userId));
  for (const { role, ...question } of waiting) {
    assert.deepEqual([await unitOf(asha), await unitOf(ravis)], [b.items[0].id, b.items[1].id]);
    await assert.rejects(answerPlan(pool, { ...question, userId: b.owners[0].id, yes: true }), code('NOT_ASKED'));
    await answerPlan(pool, { ...question, yes: true });
  }
  assert.deepEqual([await unitOf(asha), await unitOf(ravis)], [b.items[1].id, b.items[2].id]);
});

test('the units are kept free while people think, and are free again after a no', async () => {
  const { b, asha } = await chain();
  await tick(pool);
  const sam = await b.addUser('sam');
  await assert.rejects(exact(b, sam, 2, 60, 110), (error) => {
    assert.equal(error.code, 'ALREADY_BOOKED');
    assert.ok(error.details.nextFree >= soon(115), 'the next free time knows about the plan too');
    return true;
  });
  await assert.rejects(byType(b, sam, 60, 110), code('ALREADY_BOOKED'));
  const { role, ...question } = (await questions(pool))[0];
  assert.deepEqual(await answerPlan(pool, { ...question, yes: false }), { status: 'refused' });
  await assert.rejects(answerPlan(pool, { ...question, yes: true }), code('TOO_LATE'));
  assert.equal((await planOf(asha)).status, 'refused');
  await exact(b, sam, 2, 60, 110);
});

test('Ravi says no: he keeps his booking and is not asked again, even if another unit would fit him', async () => {
  const { b, ravi, asha, ravis } = await chain();
  const other = await b.addUser('other');
  b.items.push(await b.addItem(other));
  await agreed(exact(b, await b.addUser('sam'), 3, 125, 180)); // like C: free long enough for Ravi only
  await tick(pool);
  const { role, ...question } = (await questions(pool)).find((q) => q.userId === ravi.id);
  await answerPlan(pool, { ...question, yes: false });
  await tick(pool);
  assert.deepEqual(await questions(pool), []);
  assert.deepEqual([await unitOf(asha), await unitOf(ravis)], [b.items[0].id, b.items[1].id]);
  assert.equal((await booking(ravis)).status, 'held');
});

test('an owner says no: the next plan asks a different owner, and the no does not hurt their other bookings', async () => {
  const { b, asha, ravis } = await chain();
  await tick(pool);
  const spare = await b.addUser('spare');
  const spareItem = await b.addItem(spare);
  const { role, ...question } = (await questions(pool)).find((q) => q.bookingId === asha && q.role === 'owner');
  await answerPlan(pool, { ...question, yes: false });
  await settle();
  assert.equal(await unitOf(asha), spareItem.id);
  assert.equal(await unitOf(ravis), b.items[1].id);
  assert.equal((await pool.query('SELECT 1 FROM refusals WHERE booking_id = $1', [ravis])).rowCount, 0);
});

test('someone does not answer: nothing changes, and the next plan leaves them out', async () => {
  const { b, asha, ravis } = await chain();
  await tick(pool);
  for (const { role, ...question } of (await questions(pool)).slice(0, 3)) await answerPlan(pool, { ...question, yes: true });
  await agePlans(pool, 200);
  const [last] = await questions(pool);
  await assert.rejects(answerPlan(pool, { planId: last.planId, bookingId: last.bookingId, userId: last.userId, yes: true }), code('TOO_LATE'));
  await tick(pool);
  assert.equal((await pool.query('SELECT status FROM plans WHERE id = $1', [last.planId])).rows[0].status, 'timeout');
  assert.deepEqual([await unitOf(asha), await unitOf(ravis)], [b.items[0].id, b.items[1].id]);
  assert.ok(!(await questions(pool)).some((q) => q.userId === last.userId));
});

test('a plan ends by itself when the item comes back, or when someone in it cancels', async () => {
  const one = await chain();
  await tick(pool);
  await gotItBack(pool, { bookingId: one.loan.bookingId, userId: one.b.owners[0].id });
  await tick(pool);
  assert.equal((await planOf(one.asha)).status, 'changed');
  assert.deepEqual(await questions(pool), []);

  const two = await chain();
  await tick(pool);
  await cancelBooking(pool, { bookingId: two.ravis, userId: two.ravi.id });
  await tick(pool);
  const { rows } = await pool.query('SELECT status FROM plans WHERE booking_id = $1 ORDER BY id', [two.asha]);
  assert.deepEqual(rows.map((p) => p.status), ['changed', 'asking'], 'B is free now, so the new plan has one move');
  await everyoneAgrees(pool);
  assert.equal(await unitOf(two.asha), two.b.items[1].id);
});

test('the item comes back just before the last yes: nobody is moved for nothing', async () => {
  const { b, asha, ravis, loan } = await chain();
  await tick(pool);
  await gotItBack(pool, { bookingId: loan.bookingId, userId: b.owners[0].id });
  await everyoneAgrees(pool);
  assert.equal((await planOf(asha)).status, 'changed');
  assert.deepEqual([await unitOf(asha), await unitOf(ravis)], [b.items[0].id, b.items[1].id]);
});

test('too close to the start to ask everyone: no plan, and a new search at the start', async () => {
  const { asha, loan } = await chain();
  await ageBooking(pool, asha, 52);
  await ageBooking(pool, loan.bookingId, 52);
  await tick(pool);
  assert.equal(await planOf(asha), undefined);
  await ageBooking(pool, asha, 9);
  await tick(pool);
  assert.equal((await booking(asha)).status, 'released');
});

test('only this model: a different model is never offered, and the owner of a club item is asked too', async () => {
  const b = await makeBlock(pool, { helpers: 0 });
  const [x, y, z] = [await b.addUser('x'), await b.addUser('y'), await b.addUser('z')];
  b.owners.push(x);
  b.items.push(await b.addItem(x, { model: 'Casio fx-991EX' }));
  await b.addItem(y, { model: 'Casio fx-82MS' });
  const loan = await lateLoan(b);
  const { bookingId } = await agreed(bookAhead(pool, b.asha.id, { typeId: b.type.id, model: 'casio FX-991EX', ...at(60, 120) }));
  assert.equal(await unitOf(bookingId), b.items[0].id);
  await loan.makeLate();
  await tick(pool);
  assert.equal(await planOf(bookingId), undefined, 'there is a free one, but it is the wrong model');
  const right = await b.addItem(z, { model: 'Casio fx-991EX', club: 'Maths Club' });
  await pool.query('UPDATE bookings SET repair_at = now() WHERE id = $1', [bookingId]);
  await tick(pool);
  assert.deepEqual((await questions(pool)).map((q) => q.role).sort(), ['borrower', 'owner']);
  await everyoneAgrees(pool);
  assert.equal(await unitOf(bookingId), right.id);
});

// ---------- Races ----------

const noClash = async () => assert.equal((await pool.query(
  `SELECT 1 FROM bookings a JOIN bookings b ON a.item_id = b.item_id AND a.id < b.id AND a.during && b.during
   WHERE a.status IN ('held', 'out', 'late') AND b.status IN ('held', 'out', 'late')`)).rowCount, 0);

test('four servers make one plan, and four yeses at the same moment move each booking once', async () => {
  const { asha, ravis } = await chain();
  await Promise.all(Array.from({ length: 4 }, () => tick(pool)));
  assert.equal((await history(asha)).filter((what) => what === 'plan_asked').length, 1);
  const waiting = await questions(pool);
  assert.equal(waiting.length, 4);
  const answers = await Promise.all(waiting.map(({ role, ...question }) => answerPlan(pool, { ...question, yes: true })));
  assert.deepEqual(answers.map((a) => a.status).sort(), ['asking', 'asking', 'asking', 'done']);
  assert.equal((await booking(asha)).moves, 1);
  assert.equal((await booking(ravis)).moves, 1);
  assert.equal((await history(asha)).filter((what) => what === 'moved').length, 1);
});

test('someone cancels at the moment their booking is moved: it is cancelled, not "not found"', async () => {
  const { b, ravi, ravis } = await chain();
  const planner = await pool.connect();
  try {
    await planner.query('BEGIN');
    await planner.query('UPDATE bookings SET item_id = $2 WHERE id = $1', [ravis, b.items[2].id]);
    const cancelled = cancelBooking(pool, { bookingId: ravis, userId: ravi.id });
    await new Promise((r) => setTimeout(r, 100));
    await planner.query('COMMIT');
    await cancelled;
  } finally {
    planner.release();
  }
  assert.equal((await booking(ravis)).status, 'cancelled');
});

test('plans while people book, cancel and answer: never a double booking or a strange error', async () => {
  const known = ['ALREADY_BOOKED', 'NOT_BOOKABLE', 'ITEM_BUSY', 'TOO_LATE', 'NOT_ASKED'];
  let moved = 0;
  for (let round = 0; round < 15; round++) {
    const { b, ravi, ravis } = await chain();
    const sam = await b.addUser('sam');
    const ask = await createAsk(pool, sam.id, { typeId: b.type.id, minutes: 100 });
    const extra = await Promise.all(Array.from({ length: 6 }, (_, i) => b.addUser(`x${i}`)));
    const problems = [];
    await tick(pool, (e) => problems.push(e));
    const results = await Promise.allSettled([
      tick(pool, (e) => problems.push(e)), tick(pool, (e) => problems.push(e)),
      ...(await questions(pool)).map(({ role, ...question }, i) => answerPlan(pool, { ...question, yes: round % 7 !== 6 || i > 0 })),
      // In some rounds others go for the free unit too, and in the rest the chain has a chance.
      ...(round % 3 === 1 ? ask.asked.map((userId) => acceptAsk(pool, { askId: ask.id, userId })) : []),
      ...extra.map((p, i) => (i % 2 ? byType(b, p, 60 + i * 5, 130) : exact(b, p, round % 3 === 2 && i === 2 ? 2 : 1, 50 + i, 125))),
      ...(round % 5 ? [] : [cancelBooking(pool, { bookingId: ravis, userId: ravi.id })]),
    ]);
    assert.deepEqual(problems, []);
    for (const r of results) if (r.status === 'rejected') assert.ok(known.includes(r.reason.code), r.reason.stack);
    await noClash();
    moved += (await pool.query(`SELECT 1 FROM events e JOIN bookings k ON k.id = e.booking_id WHERE what = 'moved' AND borrower_id IN ($1, $2)`, [b.asha.id, ravi.id])).rowCount;
  }
  assert.ok(moved >= 5, `only ${moved} moves, so this did not test much`);
});

test('a full type with more people than database connections: everyone gets an answer', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const people = await Promise.all(Array.from({ length: 12 }, (_, i) => b.addUser(`q${i}`)));
  const { rows: [{ name }] } = await pool.query('SELECT current_database() AS name');
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const small = createPool(url.href, { max: 3, connectionTimeoutMillis: 3000 });
  try {
    const results = await Promise.allSettled(people.map((p) => bookAhead(small, p.id, { typeId: b.type.id, ...at(60, 120) })));
    assert.deepEqual(results.map((r) => r.reason?.code ?? 'booked').sort(), [...Array(11).fill('ALREADY_BOOKED'), 'booked']);
  } finally {
    await small.end();
  }
});

test('a unit is promised to someone else while the last yes is saved: nothing moves', async () => {
  const { b, asha, ravis } = await chain();
  const sam = await b.addUser('sam');
  const rival = await pool.connect();
  await tick(pool);
  const waiting = await questions(pool), last = waiting.pop();
  for (const { role, ...question } of waiting) await answerPlan(pool, { ...question, yes: true });
  try {
    await rival.query('BEGIN');
    await rival.query(`INSERT INTO bookings (item_id, borrower_id, during, collect_by) VALUES ($1, $2, tstzrange($3, $4), $3)`,
      [b.items[2].id, sam.id, soon(70), soon(110)]);
    const saving = answerPlan(pool, { planId: last.planId, bookingId: last.bookingId, userId: last.userId, yes: true });
    for (let locked = 0, tries = 0; !locked; tries++) {
      assert.ok(tries < 2000, 'the last yes never reached the race');
      ({ rowCount: locked } = await pool.query(
        `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`));
    }
    await rival.query('COMMIT');
    assert.deepEqual(await saving, { status: 'changed' });
  } finally {
    rival.release();
  }
  assert.equal((await booking(asha)).item_id, b.items[0].id);
  assert.equal((await booking(ravis)).item_id, b.items[1].id);
  await noClash();
});
