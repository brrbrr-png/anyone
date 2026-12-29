// Where we look, who is near, "did you hand it over?", and items that a campus adds itself.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { adminOverview, answerSuggestion, saveArea } from '../src/admin.js';
import { acceptAsk, createAsk, openRequests, seeAsk, widenAsk } from '../src/asks.js';
import { answerHandover, bookAhead, cancelBooking, codeFor, gotItBack, handOver } from '../src/bookings.js';
import { home } from '../src/home.js';
import { addItem, itemTypes, looksLike, mySuggestions, suggestType } from '../src/items.js';
import { tick } from '../src/worker.js';
import { ageAsk, ageBooking, code, makeBlock, ownerSaysYes, pingsOf, releaseTogether, row, soon, startDatabase } from './helpers.js';

const SECRET = 'secret-secret-secret';
let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop());

const ask = (b, options = {}) => createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, ...options });
const see = async (user) => home(pool, SECRET, await row(pool, 'users', user.id));
const live = (person, area) => pool.query('UPDATE users SET area_id = $2 WHERE id = $1', [person.id, area?.id ?? null]);
async function withAreas(helpers) {
  const b = await makeBlock(pool, { helpers });
  for (const name of ['Block 14', 'Block 15']) await saveArea(pool, { adminId: b.admin.id, name });
  const { rows: areas } = await pool.query('SELECT * FROM areas WHERE block_id = $1 ORDER BY name', [b.block.id]);
  return { ...b, areas };
}

// ---------- Where to look ----------

test('"only Block 14" asks only people who live there, and nobody else sees or answers it', async () => {
  const b = await withAreas(3), [inside, other, outsideCampus] = b.owners;
  await live(inside, b.areas[0]);
  await live(other, b.areas[1]);
  const { id, asked } = await ask(b, { area: b.areas[0].id });
  assert.deepEqual(asked, [inside.id]);
  for (const person of [other, outsideCampus]) {
    assert.deepEqual(await openRequests(pool, await row(pool, 'users', person.id)), []);
    await assert.rejects(acceptAsk(pool, { askId: id, userId: person.id }), code('NOT_ASKED'));
    await assert.rejects(seeAsk(pool, { askId: id, userId: person.id }), code('NOT_ASKED'));
  }
  assert.equal((await openRequests(pool, await row(pool, 'users', inside.id))).length, 1);
  assert.equal((await see(b.asha)).ask.area, 'Block 14');
});

test('nobody there has one: the borrower can look in the full campus, and only the borrower', async () => {
  const b = await withAreas(2);
  const { id, asked } = await ask(b, { area: b.areas[0].id });
  assert.deepEqual(asked, []);
  await assert.rejects(widenAsk(pool, { askId: id, userId: b.owners[0].id }), code('NOT_YOURS'));
  await Promise.all([1, 2, 3].map(() => widenAsk(pool, { askId: id, userId: b.asha.id })));
  assert.deepEqual(Object.values(await pingsOf(pool, id)), ['waiting', 'waiting']);
  assert.equal((await row(pool, 'asks', id)).round, 1);
});

test('a booking for later stays in the chosen place, also when the planner looks for another unit', async () => {
  const b = await withAreas(2);
  await live(b.owners[0], b.areas[0]);
  await assert.rejects(bookAhead(pool, b.asha.id, { typeId: b.type.id, area: b.areas[1].id, from: soon(60), to: soon(120) }), code('NOT_BOOKABLE'));
  const { bookingId } = await bookAhead(pool, b.asha.id, { typeId: b.type.id, area: b.areas[0].id, from: soon(60), to: soon(120) });
  assert.equal((await row(pool, 'bookings', bookingId)).item_id, b.items[0].id);
  await ownerSaysYes(pool, bookingId);
  await pool.query('UPDATE bookings SET unsure = true WHERE id = $1', [bookingId]);
  await tick(pool);
  const plans = async () => (await pool.query('SELECT 1 FROM plans WHERE booking_id = $1', [bookingId])).rowCount;
  assert.equal(await plans(), 0, 'the other owner does not live there');
  await live(b.owners[1], b.areas[0]);
  await pool.query('UPDATE bookings SET repair_at = now() WHERE id = $1', [bookingId]);
  await tick(pool);
  assert.equal(await plans(), 1);
});

test('the list of places: only for the admin, no doubles, and a place in use cannot disappear', async () => {
  const b = await withAreas(1), stranger = await makeBlock(pool), [area, unused] = b.areas;
  await assert.rejects(saveArea(pool, { adminId: b.asha.id, name: 'My room' }), code('ADMIN_ONLY'));
  await assert.rejects(saveArea(pool, { adminId: b.admin.id, name: 'block 14' }), code('ALREADY_THERE'));
  await assert.rejects(saveArea(pool, { adminId: stranger.admin.id, areaId: area.id, name: 'Mine' }), code('NOT_FOUND'));
  await live(b.owners[0], area);
  await assert.rejects(saveArea(pool, { adminId: b.admin.id, areaId: area.id, name: '' }), code('IN_USE'));
  await saveArea(pool, { adminId: b.admin.id, areaId: unused.id, name: '' });
  assert.equal((await see(b.asha)).areas.length, 1);
});

// ---------- Near first ----------

test('people who live at the meeting place are asked first, all at once, and then the others', async () => {
  const b = await withAreas(13);
  for (const person of b.owners.slice(0, 10)) await live(person, b.areas[0]);
  const { id, asked } = await ask(b, { place: 'Block 14, main door' });
  assert.deepEqual(asked.sort(), b.owners.slice(0, 10).map((p) => p.id).sort());
  await ageAsk(pool, id, 121);
  await tick(pool);
  assert.equal(Object.keys(await pingsOf(pool, id)).length, 13);
});

test('whoever asked or met at that place in the last two hours is near, and later they are not', async () => {
  const b = await makeBlock(pool, { helpers: 4 }), [asker, lender] = b.owners;
  await pool.query(`INSERT INTO asks (asker_id, type_id, minutes, status, place) VALUES ($1, $2, 60, 'cancelled', 'library, second floor')`, [asker.id, b.type.id]);
  const friend = await b.addUser('friend');
  const { id: before } = await createAsk(pool, friend.id, { typeId: b.type.id, minutes: 60, place: 'Library' });
  await ageAsk(pool, before, 121); // the lender was not near yet, so they are asked in the second step
  await tick(pool);
  const { bookingId } = await acceptAsk(pool, { askId: before, userId: lender.id });
  await handOver(pool, SECRET, { bookingId, userId: lender.id, code: codeFor(SECRET, bookingId) });
  await gotItBack(pool, { bookingId, userId: lender.id });

  const { id, asked } = await ask(b, { place: 'Library, main door' });
  assert.deepEqual(asked.sort(), [asker.id, lender.id].sort());
  await pool.query(`UPDATE asks SET status = 'cancelled' WHERE id = $1`, [id]);
  await pool.query(`UPDATE asks SET created_at = created_at - interval '3 hours'`);
  await pool.query(`UPDATE events SET at = at - interval '3 hours'`);
  assert.equal((await ask(b, { place: 'Library' })).asked.length, 4, 'nobody is near, so the campus is asked at once');
});

test('people who are often at the place come first, but only as many as we need', async () => {
  const b = await makeBlock(pool, { helpers: 30 });
  const often = b.owners.slice(0, 20).map((p) => p.id);
  await pool.query(`UPDATE users SET spots = '{Food Court 1,Library}' WHERE id = ANY($1)`, [often]);
  const { id, asked } = await ask(b, { place: 'Library, main door' });
  assert.ok(asked.length > 1 && asked.length <= 8);
  assert.ok(asked.every((person) => often.includes(person)));
  await ageAsk(pool, id, 121);
  await tick(pool);
  const second = Object.keys(await pingsOf(pool, id)).map(Number).filter((person) => !asked.includes(person));
  assert.ok(second.length && second.every((person) => often.includes(person)), 'the second group is also often there');
});

test('someone who was there a short time ago is asked together with the people who are often there', async () => {
  const b = await withAreas(4), [there, often] = b.owners;
  await live(there, b.areas[0]);
  await pool.query(`UPDATE users SET spots = '{Block 14}' WHERE id = $1`, [often.id]);
  assert.deepEqual((await ask(b, { place: 'Block 14' })).asked.sort(), [there.id, often.id].sort());
});

// ---------- "Did you hand it over?" ----------

async function noCode(options) {
  const b = await makeBlock(pool, { helpers: 1 }), [owner] = b.owners;
  if (options?.giveaway) await pool.query('UPDATE items SET giveaway = true WHERE owner_id = $1', [owner.id]);
  const { id } = await ask(b);
  const { bookingId } = await acceptAsk(pool, { askId: id, userId: owner.id });
  const answer = (person, yes) => answerHandover(pool, { bookingId, userId: person.id, yes });
  await assert.rejects(answer(owner, true), code('TOO_LATE')); // nobody asked yet
  await wait(bookingId);
  assert.equal((await row(pool, 'bookings', bookingId)).status, 'held');
  return { b, owner, bookingId, answer, status: async () => (await row(pool, 'bookings', bookingId)).status };
}
const wait = async (bookingId) => { await ageBooking(pool, bookingId, 11); await tick(pool); }; // once

test('nobody typed the code: both are asked, and the code still works', async () => {
  const { b, owner, bookingId, status } = await noCode();
  assert.equal((await see(owner)).lending[0].handoverAsked, true);
  assert.equal((await see(b.asha)).borrowing[0].handoverAsked, true);
  await handOver(pool, SECRET, { bookingId, userId: owner.id, code: codeFor(SECRET, bookingId) });
  assert.equal(await status(), 'out');
});

test('the borrower has it: the loan starts. The owner did not give it: the item is free', async () => {
  const one = await noCode();
  await one.answer(one.b.asha, true);
  assert.equal(await one.status(), 'out');
  const two = await noCode();
  await two.answer(two.owner, false);
  assert.equal(await two.status(), 'released');
  await assert.rejects(two.answer(two.b.asha, true), code('TOO_LATE'));
});

test('the owner gave it and the borrower is silent: the loan starts, and the borrower cannot cancel first', async () => {
  const { b, owner, bookingId, answer, status } = await noCode();
  await answer(owner, true);
  await assert.rejects(cancelBooking(pool, { bookingId, userId: b.asha.id }), code('ANSWER_FIRST'));
  await wait(bookingId);
  assert.equal(await status(), 'out');
});

test('they do not agree: an admin decides. Only the borrower says no, or nobody answers: the item is free', async () => {
  const one = await noCode();
  await one.answer(one.b.asha, false);
  assert.equal(await one.status(), 'held');
  await one.answer(one.owner, true);
  assert.equal(await one.status(), 'disputed');
  const two = await noCode();
  await two.answer(two.b.asha, false);
  await wait(two.bookingId);
  assert.equal(await two.status(), 'released');
  const three = await noCode();
  await assert.rejects(three.answer(await three.b.addUser('stranger'), true), code('NOT_YOURS'));
  await wait(three.bookingId);
  assert.equal(await three.status(), 'released');
});

test('both answers at the same moment give one result, and a given item leaves the list', async () => {
  const { b, owner, bookingId, answer, status } = await noCode({ giveaway: true });
  await releaseTogether(pool, 'bookings', bookingId, [() => answer(owner, true), () => answer(b.asha, true)]);
  assert.equal(await status(), 'returned');
  assert.equal((await pool.query('SELECT 1 FROM items WHERE owner_id = $1 AND active', [owner.id])).rowCount, 0);
});

// ---------- New items ----------

test('almost the same names are found, other names are not', () => {
  for (const [a, b] of [['calculater', 'Scientific calculator'], ['big bucket', 'Bucket'], ['HDMI-cable', 'HDMI cable'], ['screw driver', 'Screwdriver set']]) assert.ok(looksLike(a, b), a);
  for (const [a, b] of [['Kettle', 'Bucket'], ['Guitar', 'Steamer'], ['Hair dryer', 'Iron']]) assert.ok(!looksLike(a, b), a);
});

test('a new item: similar names first, then the admin adds it for this campus only', async () => {
  const b = await makeBlock(pool), other = await makeBlock(pool);
  const suggest = (user, name, sure) => row(pool, 'users', user.id).then((u) => suggestType(pool, u, { name, group: 'room', sure }));
  assert.equal((await suggest(b.asha, b.type.name.toUpperCase(), true)).same, true, '"sure" does not add the same name again');
  assert.ok((await suggest(b.asha, 'Calculater')).similar.length);
  assert.deepEqual(await suggest(b.asha, 'Kettel'), { sent: true });
  await assert.rejects(suggest(b.owners[0], 'kettel'), code('ALREADY_SENT'));

  const [{ id: suggestionId, person }] = (await adminOverview(pool, b.admin.id)).suggestions;
  assert.equal(person, 'asha');
  assert.deepEqual((await adminOverview(pool, other.admin.id)).suggestions, []);
  const add = (adminId) => answerSuggestion(pool, { suggestionId, adminId, add: true, name: 'Kettle', group: 'room' });
  await assert.rejects(add(other.admin.id), code('ADMIN_ONLY'));
  await assert.rejects(add(b.asha.id), code('ADMIN_ONLY'));
  const twice = await Promise.allSettled([add(b.admin.id), add(b.admin.id)]);
  assert.equal(twice.filter((x) => x.status === 'fulfilled').length, 1);

  const kettle = (await itemTypes(pool, b.block.id)).find((t) => t.name === 'Kettle');
  assert.ok(kettle);
  assert.ok(!(await itemTypes(pool, other.block.id)).some((t) => t.name === 'Kettle'));
  await assert.rejects(addItem(pool, other.asha.id, { typeId: kettle.id, bookable: false }), code('BAD_INPUT'));
  assert.equal((await mySuggestions(pool, b.asha.id))[0].typeId, kettle.id);
  await addItem(pool, b.asha.id, { typeId: kettle.id, bookable: false });
  assert.deepEqual(await mySuggestions(pool, b.asha.id), [], 'they listed it, so there is nothing more to say');
});

test('three suggestions wait at most, and a refused one gives room again', async () => {
  const b = await makeBlock(pool), asha = await row(pool, 'users', b.asha.id);
  const suggest = (name) => suggestType(pool, asha, { name, group: 'sports', sure: true });
  const results = await Promise.allSettled(['Tent', 'Guitar', 'Chessboard', 'Yoga mat', 'Kite'].map(suggest));
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 3);
  const [first] = (await adminOverview(pool, b.admin.id)).suggestions;
  await answerSuggestion(pool, { suggestionId: first.id, adminId: b.admin.id, add: false });
  assert.deepEqual(await suggest('Sleeping bag'), { sent: true });
});
