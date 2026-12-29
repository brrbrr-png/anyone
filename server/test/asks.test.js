import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createSampleBlock } from '../db/sample-block.js';
import { acceptAsk, cancelAsk, createAsk, declineAsk, nextRound } from '../src/asks.js';
import { helperFellThrough } from '../src/bookings.js';
import { transaction } from '../src/db.js';
import { tick } from '../src/worker.js';
import { ageAsk, code, makeBlock, pingsOf, releaseTogether, row, startDatabase } from './helpers.js';

let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop?.());

const askFor = (b, user = b.asha) => createAsk(pool, user.id, { typeId: b.type.id, minutes: 60 });

test('asks a few owners, never the asker or people without the item', async () => {
  const b = await makeBlock(pool, { helpers: 12 });
  await b.addItem(b.asha);
  const ask = await askFor(b);
  assert.equal(ask.asked.length, 5);
  assert.ok(ask.asked.every((id) => b.owners.some((o) => o.id === id)));
});

test('20 people say yes at the same moment: exactly one wins', async () => {
  const b = await makeBlock(pool, { helpers: 20 });
  const ask = await askFor(b);
  for (const o of b.owners)
    await pool.query(`INSERT INTO pings (ask_id, user_id, reason) VALUES ($1, $2, 'test') ON CONFLICT DO NOTHING`, [ask.id, o.id]);
  const results = await releaseTogether(pool, 'asks', ask.id, b.owners.map((o) => () => acceptAsk(pool, { askId: ask.id, userId: o.id })));
  assert.equal(results.filter((r) => r.value?.accepted).length, 1);
  const { rows } = await pool.query('SELECT * FROM bookings WHERE ask_id = $1', [ask.id]);
  assert.equal(rows.length, 1);
  const answers = Object.values(await pingsOf(pool, ask.id));
  assert.equal(answers.filter((s) => s === 'yes').length, 1);
  assert.equal(answers.filter((s) => s === 'too_late').length, 19);
});

test('one item cannot be promised to two people at once', async () => {
  const b = await makeBlock(pool);
  const ravi = await b.addUser('ravi');
  const asks = [await askFor(b), await askFor(b, ravi)];
  const results = await Promise.allSettled(asks.map((a) => acceptAsk(pool, { askId: a.id, userId: b.owners[0].id })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'ITEM_BUSY');
});

test('a person whom we did not ask can only make an offer, never book', async () => {
  const b = await makeBlock(pool);
  const ask = await askFor(b);
  const stranger = await b.addUser('stranger');
  await b.addItem(stranger);
  assert.deepEqual(await acceptAsk(pool, { askId: ask.id, userId: stranger.id }), { accepted: false, offered: true });
  assert.equal((await row(pool, 'asks', ask.id)).status, 'open');
});

test('one request at a time, even when tapped 10 times at once', async () => {
  const b = await makeBlock(pool, { helpers: 3 });
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => askFor(b)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'ONE_AT_A_TIME'));
});

test('nobody is asked more than 10 times a day, even by 15 requests at once', async () => {
  const b = await makeBlock(pool);
  const people = [];
  for (let i = 0; i < 15; i++) people.push(await b.addUser(`person${i}`));
  await Promise.all(people.map((p) => askFor(b, p)));
  const { rows: [{ count }] } = await pool.query('SELECT count(*)::int FROM pings WHERE user_id = $1', [b.owners[0].id]);
  assert.equal(count, 10);
});

test('quiet and blocked people are left alone', async () => {
  const b = await makeBlock(pool, { helpers: 3 });
  await pool.query('UPDATE users SET quiet = true WHERE id = $1', [b.owners[0].id]);
  await pool.query('UPDATE users SET blocked = true WHERE id = $1', [b.owners[1].id]);
  assert.deepEqual((await askFor(b)).asked, [b.owners[2].id]);
});

test('private items are asked only of people who opted in', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  await pool.query('UPDATE item_types SET discreet = true WHERE id = $1', [b.type.id]);
  await pool.query('UPDATE users SET discreet_helper = true WHERE id = $1', [b.owners[1].id]);
  assert.deepEqual((await askFor(b)).asked, [b.owners[1].id]);
});

test('nobody has one: the request waits, and asks someone who lists the item later', async () => {
  const b = await makeBlock(pool, { helpers: 0 });
  const ask = await askFor(b);
  assert.deepEqual([ask.status, ask.asked], ['open', []]);
  const late = await b.addUser('late');
  await b.addItem(late);
  await ageAsk(pool, ask.id, 901);
  await tick(pool);
  assert.deepEqual(await pingsOf(pool, ask.id), { [late.id]: 'waiting' });
});

test('no answer in 2 minutes: the next group is asked, then the request waits quietly', async () => {
  const b = await makeBlock(pool, { helpers: 7 });
  const ask = await askFor(b);
  await tick(pool);
  assert.equal((await row(pool, 'asks', ask.id)).round, 1, 'too early to ask more people');
  await ageAsk(pool, ask.id, 121);
  await tick(pool);
  assert.equal(Object.keys(await pingsOf(pool, ask.id)).length, 7);
  await ageAsk(pool, ask.id, 121);
  await tick(pool);
  const quiet = await row(pool, 'asks', ask.id);
  assert.deepEqual([quiet.status, quiet.quiet_since !== null], ['open', true]);
  assert.ok(Object.values(await pingsOf(pool, ask.id)).every((s) => s === 'waiting'), 'they can still say yes');
});

test('the demo block runs its timers faster', async () => {
  const b = await makeBlock(pool, { helpers: 7, speedup: 12 });
  const ask = await askFor(b);
  await ageAsk(pool, ask.id, 11);
  await tick(pool);
  assert.equal((await row(pool, 'asks', ask.id)).round, 2);
});

test('if everyone says no, the next group is asked immediately', async () => {
  const b = await makeBlock(pool, { helpers: 7 });
  const ask = await askFor(b);
  for (const id of ask.asked) await declineAsk(pool, { askId: ask.id, userId: id });
  assert.equal((await row(pool, 'asks', ask.id)).round, 2);
});

test('cancelling clears every phone, and people who had no time to answer are not blamed', async () => {
  const b = await makeBlock(pool, { helpers: 3 });
  const ask = await askFor(b);
  const { cleared } = await cancelAsk(pool, { askId: ask.id, userId: b.asha.id });
  assert.equal(cleared.length, 3);
  assert.ok(Object.values(await pingsOf(pool, ask.id)).every((s) => s === 'cleared'));
  await assert.rejects(cancelAsk(pool, { askId: ask.id, userId: b.asha.id }), code('TOO_LATE'));
});

test('helper goes silent: the app goes back to someone who was willing', async () => {
  const b = await makeBlock(pool, { helpers: 3 });
  const ask = await askFor(b);
  const [first, second] = ask.asked;
  const { bookingId } = await acceptAsk(pool, { askId: ask.id, userId: first });
  assert.equal((await acceptAsk(pool, { askId: ask.id, userId: second })).accepted, false);
  await helperFellThrough(pool, { bookingId, userId: b.asha.id });
  assert.equal((await row(pool, 'asks', ask.id)).status, 'open');
  assert.equal((await pingsOf(pool, ask.id))[first], 'ignored');
  assert.equal((await acceptAsk(pool, { askId: ask.id, userId: second })).accepted, true);
});

test('accept and cancel at the same moment never both succeed', async () => {
  for (let i = 0; i < 10; i++) {
    const b = await makeBlock(pool);
    const ask = await askFor(b);
    const [accepted, cancelled] = await Promise.allSettled([
      acceptAsk(pool, { askId: ask.id, userId: b.owners[0].id }), cancelAsk(pool, { askId: ask.id, userId: b.asha.id })]);
    assert.notEqual(accepted.value?.accepted ?? false, cancelled.status === 'fulfilled');
  }
});

test('accepting while the next group is being asked: nobody is left waiting for a finished request', async () => {
  for (let i = 0; i < 6; i++) {
    const b = await makeBlock(pool, { helpers: 9 });
    const ask = await askFor(b);
    const actions = [() => acceptAsk(pool, { askId: ask.id, userId: ask.asked[0] }), () => transaction(pool, (db) => nextRound(db, ask.id))];
    const results = await releaseTogether(pool, 'asks', ask.id, i % 2 ? actions : actions.reverse());
    assert.ok(results.some((r) => r.value?.accepted));
    assert.equal((await row(pool, 'asks', ask.id)).status, 'matched');
    assert.ok(!Object.values(await pingsOf(pool, ask.id)).includes('waiting'));
  }
});

test('the sample block works from start to finish', async () => {
  const { block, users, types } = await createSampleBlock(pool, { students: 120 });
  assert.equal(users.length, 120);
  // Every sample block has one guaranteed club projector, so this test is deterministic.
  const typeId = types.find((t) => t.name === 'Projector').id;
  const ask = await createAsk(pool, users[5].id, { typeId, minutes: 60 });
  assert.ok(ask.asked.length >= 1 && ask.asked.length <= 8);
  assert.equal((await acceptAsk(pool, { askId: ask.id, userId: ask.asked[0] })).accepted, true);
  assert.equal((await createSampleBlock(pool, { students: 20 })).block.id > block.id, true, 'a second visitor gets a separate block');
});
