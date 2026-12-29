// What happens when an owner says no, changes their mind, is blocked, or says nothing.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { blockPerson } from '../src/admin.js';
import { alertsFor } from '../src/alerts.js';
import { createAsk } from '../src/asks.js';
import { bookAhead, codeFor, confirmBooking, handOver, helperFellThrough } from '../src/bookings.js';
import { home } from '../src/home.js';
import { bookableItems, changeItem, removeItem } from '../src/items.js';
import { answerPlan } from '../src/plans.js';
import { tick } from '../src/worker.js';
import { ageBooking, code, everyoneAgrees, makeBlock, ownerSaysYes, questions, row, soon, startDatabase } from './helpers.js';

const SECRET = 'test-secret';
let pool, stop;
before(async () => ({ pool, stop } = await startDatabase()));
after(() => stop());

const at = (from, to) => ({ from: soon(from), to: soon(to) });
const byType = async (b, person, from, to) => ownerSaysYes(pool, (await bookAhead(pool, person.id, { typeId: b.type.id, ...at(from, to) })).bookingId);
const exact = async (b, person, unit, from, to) => ownerSaysYes(pool, (await bookAhead(pool, person.id, { itemId: b.items[unit].id, ...at(from, to) })).bookingId);
const request = async (b, person, from, to) => (await bookAhead(pool, person.id, { typeId: b.type.id, ...at(from, to) })).bookingId;
// The worker asks, and everyone says yes.
const settle = async () => { await tick(pool); await everyoneAgrees(pool); };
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
  await settle();
  assert.equal((await booking(id)).status, 'held');
  assert.notEqual(await currentOwner(id), refused);
});

test('an owner who said no never gets that booking back, also not with another unit', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  await b.addItem(b.owners[0]);
  await b.addItem(b.owners[1]);
  const id = await byType(b, b.asha, 60, 120);
  const first = await refuse(id);
  await settle();
  const second = await refuse(id);
  assert.notEqual(second, first);
  await settle();
  await pool.query('UPDATE bookings SET repair_at = now() WHERE id = $1', [id]);
  await settle();
  assert.equal(await currentOwner(id), second, 'nobody is left, so it stays where it is and waits');
  assert.equal((await booking(id)).status, 'held');
});

test('nobody else has one: the borrower hears it once, and the search at the start skips the owner who said no', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  await changeItem(pool, b.owners[1].id, { itemId: b.items[1].id, bookable: false }); // can be asked, but not booked
  const id = await byType(b, b.asha, 60, 120);
  const refused = await refuse(id);
  for (let i = 0; i < 3; i++) {
    await settle();
    await pool.query('UPDATE bookings SET repair_at = now() WHERE id = $1', [id]);
  }
  const told = await events(id, 'still_looking');
  assert.equal(told.length, 1);
  assert.deepEqual((await alertsFor(pool, told[0])).map((a) => a.userId), [b.asha.id]);
  await ageBooking(pool, id, 61);
  await settle();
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
  await settle();
  assert.equal(await currentOwner(ravis), b.owners[2].id);
  const spare = await b.addUser('spare');
  await b.addItem(spare);
  await refuse(ravis);
  await settle();
  assert.equal((await booking(ravis)).status, 'held');
  assert.equal(await currentOwner(ravis), spare.id);
});

test('a refused unit is still fine for someone else, so two people can swap', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const ravi = await b.addUser('ravi');
  const [asha, ravis] = [await byType(b, b.asha, 60, 120), await byType(b, ravi, 60, 120)];
  const [a, r] = [await currentOwner(asha), await currentOwner(ravis)];
  await refuse(asha);
  await settle();
  assert.deepEqual([await currentOwner(asha), await currentOwner(ravis)], [r, a]);
});

test('after the start, "Not answering" starts a new search that skips the silent owner', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await byType(b, b.asha, 0, 120);
  const silent = await currentOwner(id);
  await helperFellThrough(pool, { bookingId: id, userId: b.asha.id });
  await tick(pool);
  assert.equal((await booking(id)).status, 'released');
  assert.deepEqual(await asked(await askOf(b.asha)), b.owners.map((o) => o.id).filter((o) => o !== silent));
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
  assert.match(alert.body, /another one/);
});

test('an owner is blocked: type bookings move to someone else, also if the block and the planner cross', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await byType(b, b.asha, 60 * 24, 60 * 25);
  const blocked = await currentOwner(id);
  await blockPerson(pool, { userId: blocked, adminId: b.admin.id });
  await settle();
  assert.equal((await booking(id)).status, 'held');
  assert.notEqual(await currentOwner(id), blocked);

  // The planner picked an owner in the same moment as the admin blocked them.
  await pool.query('UPDATE users SET blocked = true WHERE id = $1', [await currentOwner(id)]);
  const rest = await b.addUser('rest');
  await b.addItem(rest);
  await settle();
  assert.equal(await currentOwner(id), rest.id);
});

test('switching off "bookable" stops new bookings and keeps the old ones', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const id = await byType(b, b.asha, 60, 120);
  const off = { itemId: b.items[0].id, bookable: false };
  await assert.rejects(changeItem(pool, b.asha.id, off), code('NOT_FOUND'));
  await changeItem(pool, b.owners[0].id, off);
  await settle();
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
  await settle();
  assert.equal((await events(id, 'starts_soon')).length, 0);
  await ageBooking(pool, id, 31);
  await settle();
  await settle();
  const sent = await events(id, 'starts_soon');
  assert.equal(sent.length, 1);
  assert.deepEqual((await alertsFor(pool, sent[0])).map((a) => a.userId).sort(), [b.asha.id, owner].sort());
  assert.equal(await currentOwner(id), owner);

  const soonBooked = await byType(b, await b.addUser('hurry'), 10, 40);
  await settle();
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
    // Everyone answers while the workers go on, until there is nothing left to ask.
    for (let again = true; again;) {
      await pool.query('UPDATE bookings SET repair_at = now() WHERE id = ANY($1)', [ids]);
      const [, , , ...answers] = await Promise.allSettled([...ticks(),
        ...(await questions(pool)).map(({ role, ...question }) => answerPlan(pool, { ...question, yes: true }))]);
      for (const a of answers) if (a.status === 'rejected') assert.ok(known.includes(a.reason.code), a.reason.stack);
      again = (await questions(pool)).length > 0;
    }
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

// ---------- The owner is asked first ----------

test('a booking is only a request until the owner says yes, and the time is kept meanwhile', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const [owner] = b.owners;
  const id = await request(b, b.asha, 0, 60);
  const [event] = await events(id, 'booked');
  assert.match((await alertsFor(pool, event))[0].title, /^Can you lend/);
  const mine = async () => (await home(pool, SECRET, b.asha)).borrowing[0];
  assert.deepEqual([(await mine()).confirmed, (await mine()).code, (await mine()).room], [false, null, null]);
  await assert.rejects(handOver(pool, SECRET, { bookingId: id, userId: owner.id, code: codeFor(SECRET, id) }), code('CANNOT_HAND_OVER'));
  await assert.rejects(request(b, await b.addUser('ravi'), 10, 50), code('ALREADY_BOOKED'));
  await assert.rejects(confirmBooking(pool, { bookingId: id, userId: b.asha.id }), code('NOT_YOURS'));
  await confirmBooking(pool, { bookingId: id, userId: owner.id });
  assert.match((await mine()).code, /^\d{4}$/);
  assert.deepEqual((await alertsFor(pool, (await events(id, 'confirmed'))[0])).map((a) => a.userId), [b.asha.id]);
});

test('a yes nine minutes after the start still gives ten minutes to pick it up', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const id = await request(b, b.asha, 0, 60);
  await ageBooking(pool, id, 9);
  await ownerSaysYes(pool, id);
  assert.ok((await booking(id)).collect_by > soon(9));
});

test('the owner does not answer: the next owner is asked, and never the silent one again', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await request(b, b.asha, 60 * 48, 60 * 49);
  const silent = await currentOwner(id);
  await tick(pool);
  assert.equal((await events(id, 'refused')).length, 0, 'they get up to 12 hours');
  await pool.query('UPDATE bookings SET answer_by = now() WHERE id = $1', [id]);
  await tick(pool);
  const waiting = (await questions(pool)).filter((q) => q.bookingId === id);
  assert.deepEqual(waiting.map((q) => q.role), ['borrower', 'owner']);
  assert.notEqual(waiting[1].userId, silent);
  await assert.rejects(confirmBooking(pool, { bookingId: id, userId: silent }), code('TOO_LATE'));
  await everyoneAgrees(pool);
  assert.notEqual(await currentOwner(id), silent);
  assert.ok((await booking(id)).confirmed_at);
});

test('yes and "I can\'t" at the same moment: both phones end up with the same answer', async () => {
  for (let i = 0; i < 6; i++) {
    const b = await makeBlock(pool, { helpers: 1 });
    const id = await request(b, b.asha, 60, 120), userId = b.owners[0].id;
    await Promise.allSettled([confirmBooking(pool, { bookingId: id, userId }), helperFellThrough(pool, { bookingId: id, userId })]);
    const { lending } = await home(pool, SECRET, b.owners[0]), { borrowing: [mine] } = await home(pool, SECRET, b.asha);
    assert.deepEqual([lending.length, mine.looking], [0, true], 'a no always wins');
  }
});

test('a club item is asked about too: nobody gets one without a yes', async () => {
  const b = await makeBlock(pool, { helpers: 0 });
  const keeper = await b.addUser('keeper');
  await b.addItem(keeper, { club: 'Film Club' });
  const { bookingId } = await bookAhead(pool, b.asha.id, { typeId: b.type.id, ...at(60, 120) });
  assert.equal((await booking(bookingId)).confirmed_at, null);
  assert.match((await alertsFor(pool, (await events(bookingId, 'booked'))[0]))[0].title, /Can you lend/);
  await confirmBooking(pool, { bookingId, userId: keeper.id });
  assert.ok((await booking(bookingId)).confirmed_at);
});

test('the wrong model: "only this model" never gives another one, and says so if there is none', async () => {
  const b = await makeBlock(pool, { helpers: 0 });
  const [x, y] = [await b.addUser('x'), await b.addUser('y')];
  await b.addItem(x, { model: 'Casio fx-82MS' });
  const right = await b.addItem(y, { model: 'Casio fx-991EX' });
  const wants = (person, model) => bookAhead(pool, person.id, { typeId: b.type.id, model, ...at(60, 120) });
  assert.equal((await booking((await wants(b.asha, 'casio fx-991ex')).bookingId)).item_id, right.id);
  await assert.rejects(wants(await b.addUser('ravi'), 'Casio fx-991EX'), code('ALREADY_BOOKED'));
  await assert.rejects(wants(await b.addUser('meera'), 'Casio fx-570'), code('NOT_BOOKABLE'));
  assert.deepEqual((await bookableItems(pool, b.asha)).map((i) => i.model), ['Casio fx-82MS', 'Casio fx-991EX']);
  await assert.rejects(changeItem(pool, y.id, { itemId: right.id, model: 'Casio fx-82MS' }), code('ITEM_BUSY'));
  await changeItem(pool, y.id, { itemId: right.id, bookable: false });
});

test('an owner who went home: no new bookings or requests until they are back', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const goAway = (minutes) => pool.query('UPDATE users SET away_until = $2 WHERE id = $1', [b.owners[0].id, minutes && soon(minutes)]);
  await goAway(60 * 24);
  await assert.rejects(request(b, b.asha, 60, 120), (error) => {
    assert.equal(error.code, 'ALREADY_BOOKED');
    assert.ok(Math.abs(error.details.nextFree - soon(60 * 24)) < 5000, 'the first free time is when they are back');
    return true;
  });
  await assert.rejects(bookAhead(pool, b.asha.id, { itemId: b.items[0].id, ...at(60, 120) }), code('ALREADY_BOOKED'));
  assert.equal((await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 30 })).asked.length, 0);
  assert.equal((await bookableItems(pool, b.asha))[0].taken.length, 1);
  await request(b, b.asha, 60 * 25, 60 * 26);
  await goAway(null);
  await request(b, b.asha, 60, 120);
});

test('an owner says yes and then goes away: only the bookings before their return need someone else', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const [x] = b.owners;
  const soonId = await exact(b, b.asha, 0, 60, 120), laterId = await exact(b, b.asha, 0, 60 * 30, 60 * 31);
  const anyId = await exact(b, await b.addUser('ravi'), 0, 180, 240);
  await pool.query('UPDATE bookings SET any_unit = true WHERE id = $1', [anyId]);
  await pool.query('UPDATE users SET away_until = $2 WHERE id = $1', [x.id, soon(60 * 24)]);
  await settle();
  assert.equal((await booking(soonId)).status, 'released', 'they wanted exactly this one, so they are told');
  assert.equal((await booking(laterId)).status, 'held');
  assert.equal(await currentOwner(anyId), b.owners[1].id);
});

test('an old yes is checked two hours before: no answer means a warning and a backup, but no cancelling', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const id = await byType(b, b.asha, 60 * 10, 60 * 11);
  const quiet = await currentOwner(id);
  await tick(pool);
  assert.equal((await events(id, 'check')).length, 0);
  await ageBooking(pool, id, 60 * 8 + 1);
  await tick(pool);
  await tick(pool);
  const [check] = await events(id, 'check');
  assert.deepEqual((await alertsFor(pool, check)).map((a) => a.userId), [quiet]);
  assert.equal((await events(id, 'check')).length, 1);
  assert.equal((await home(pool, SECRET, (await row(pool, 'users', quiet)))).lending[0].stillOk, true);

  await ageBooking(pool, id, 60);
  await tick(pool);
  const [unsure] = await events(id, 'unsure');
  assert.match((await alertsFor(pool, unsure))[0].body, /look for a backup/);
  assert.equal((await booking(id)).status, 'held');
  assert.equal((await questions(pool)).length, 2);

  // The owner answers after all, so the backup is not needed any more.
  await confirmBooking(pool, { bookingId: id, userId: quiet });
  await tick(pool);
  assert.deepEqual(await questions(pool), []);
  assert.equal(await currentOwner(id), quiet);
  assert.equal((await events(id, 'check')).length, 1, 'and we do not ask again');
});

test('a fresh yes is not checked again', async () => {
  const b = await makeBlock(pool, { helpers: 1 });
  const id = await byType(b, b.asha, 100, 160);
  await tick(pool);
  assert.equal((await events(id, 'check')).length, 0);
});
