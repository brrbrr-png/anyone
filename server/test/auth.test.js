import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { acceptAsk, createAsk } from '../src/asks.js';
import { sendCode, signIn, signOut, userFromToken } from '../src/auth.js';
import { cancelBooking } from '../src/bookings.js';
import { createDemo, makeDemoLate, prepareLateDemo } from '../src/demo.js';
import { tick } from '../src/worker.js';
import { code, everyoneAgrees, makeBlock, row, startDatabase } from './helpers.js';

let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop?.());

// Catches the email instead of sending it.
let lastCode;
const options = { secret: 'test-secret', domains: ['college.edu'], adminEmails: ['boss@college.edu'], sendEmail: async (_, c) => { lastCode = c; } };
const send = (email) => sendCode(pool, options, { email });
const enter = (email, details = {}) => signIn(pool, options, { email, code: lastCode, ...details });
const wrong = () => (lastCode === '000000' ? '111111' : '000000');

test('new student: code, then password, name, room and block, then signed in', async () => {
  const { block } = await makeBlock(pool);
  await send(' Asha@College.edu ');
  const first = await enter('asha@college.edu');
  assert.equal(first.newAccount, true);
  assert.ok(first.blocks.some((b) => b.id === block.id));
  assert.equal((await enter('asha@college.edu', { name: 'Asha', gender: 'female', blockId: block.id })).newAccount, true, 'not without a password');
  const { token, created } = await enter('asha@college.edu', { password: 'mango tree 7', name: 'Asha', gender: 'female', room: '204', blockId: block.id });
  assert.equal(created, true, 'so the website asks what she can lend');
  assert.equal((await userFromToken(pool, token)).room, '204');
  await assert.rejects(enter('asha@college.edu'), code('CODE_EXPIRED'), 'each code works once');
  await signOut(pool, token);
  await assert.rejects(userFromToken(pool, token), code('NOT_SIGNED_IN'));
});

test('only college emails are accepted', async () => {
  for (const email of ['asha@gmail.com', 'asha@college.edu.evil.com', 'a b@college.edu', 'x@y@college.edu', '', null])
    await assert.rejects(send(email), code('BAD_EMAIL'));
});

test('10 taps on "send code" send one email', async () => {
  let sent = 0;
  const results = await Promise.allSettled(Array.from({ length: 10 }, () =>
    sendCode(pool, { ...options, sendEmail: async () => { sent++; } }, { email: 'tap@college.edu' })));
  assert.equal(sent, 1);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});

test('20 wrong guesses at once: only 5 count, then even the right code stops working', async () => {
  await send('guess@college.edu');
  const tries = await Promise.allSettled(Array.from({ length: 20 }, () => enter('guess@college.edu', { code: wrong() })));
  assert.deepEqual(tries.filter((t) => t.value).map((t) => t.value.triesLeft).sort(), [0, 1, 2, 3, 4]);
  await assert.rejects(enter('guess@college.edu'), code('CODE_EXPIRED'));
});

test('codes expire after 10 minutes, and a failed email can be retried at once', async () => {
  await send('slow@college.edu');
  await pool.query(`UPDATE login_codes SET sent_at = now() - interval '11 minutes' WHERE email = 'slow@college.edu'`);
  await assert.rejects(enter('slow@college.edu'), code('CODE_EXPIRED'));
  const broken = { ...options, sendEmail: async () => { throw new Error('mail server is down'); } };
  await assert.rejects(sendCode(pool, broken, { email: 'retry@college.edu' }), /down/);
  await send('retry@college.edu');
});

test('admins come from the settings, and demo blocks are never offered to real students', async () => {
  const demo = await createDemo(pool);
  const { block } = await makeBlock(pool);
  await send('boss@college.edu');
  const { blocks } = await enter('boss@college.edu');
  assert.ok(!blocks.some((b) => b.id === demo.blockId));
  const { newAccount } = await enter('boss@college.edu', { password: 'mango tree 7', name: 'Boss', gender: 'male', room: '1', blockId: demo.blockId });
  assert.equal(newAccount, true);
  const { token } = await enter('boss@college.edu', { password: 'mango tree 7', name: 'Boss', gender: 'male', room: '1', blockId: block.id });
  assert.equal((await userFromToken(pool, token)).role, 'admin');
});

test('each demo visitor gets their own block, and an ask reaches exactly the phones on screen', async () => {
  const [demo, other] = await Promise.all([createDemo(pool), createDemo(pool)]);
  assert.notEqual(demo.blockId, other.blockId);
  const [borrower, ...helpers] = await Promise.all(demo.phones.map((p) => userFromToken(pool, p.token)));
  const ask = await createAsk(pool, borrower.id, { typeId: demo.typeId, minutes: 60 });
  assert.deepEqual([...ask.asked].sort(), helpers.map((h) => h.id).sort());
  const results = await Promise.all(helpers.map((h) => acceptAsk(pool, { askId: ask.id, userId: h.id })));
  assert.equal(results.filter((r) => r.accepted).length, 1);
  assert.equal((await row(pool, 'blocks', demo.blockId)).demo, true);
});

test('the demo keeps working: ten requests in a row reach all three helpers', async () => {
  const demo = await createDemo(pool);
  const [borrower, ...helpers] = await Promise.all(demo.phones.map((p) => userFromToken(pool, p.token)));
  for (let i = 0; i < 10; i++) {
    const ask = await createAsk(pool, borrower.id, { typeId: demo.typeId, minutes: 60 });
    assert.equal(ask.asked.length, 3, `request ${i + 1}`);
    const { bookingId } = await acceptAsk(pool, { askId: ask.id, userId: helpers[i % 3].id });
    await cancelBooking(pool, { bookingId, userId: borrower.id });
  }
});

test('the late-item demo: Ravi moves to make room for Asha, on the phones on screen', async () => {
  const demo = await createDemo(pool);
  const users = await Promise.all(demo.phones.map((p) => userFromToken(pool, p.token)));
  const [asha, first, second, ravi] = users.map((u) => u.id);
  const ownerOf = async (id) => (await pool.query('SELECT i.owner_id FROM bookings b JOIN items i ON i.id = b.item_id WHERE b.id = $1', [id])).rows[0].owner_id;
  await assert.rejects(makeDemoLate(pool, users[0]), { code: 'NOT_READY' });
  const { yours, other } = await prepareLateDemo(pool, users[0]);
  assert.deepEqual([await ownerOf(yours), await ownerOf(other)], [first, second]);
  await assert.rejects(prepareLateDemo(pool, users[0]), { code: 'ALREADY_READY' });
  await tick(pool);
  assert.deepEqual([await ownerOf(yours), await ownerOf(other)], [first, second], 'nothing moves before it is late');
  await makeDemoLate(pool, users[1]);
  await tick(pool);
  assert.deepEqual([await ownerOf(yours), await ownerOf(other)], [first, second], 'nothing moves before everyone agrees');
  await everyoneAgrees(pool);
  assert.deepEqual([await ownerOf(yours), await ownerOf(other)], [second, first]);
  assert.equal((await row(pool, 'bookings', other)).borrower_id, ravi);
  assert.equal((await row(pool, 'bookings', yours)).borrower_id, asha);

  const { asha: real } = await makeBlock(pool);
  for (const action of [prepareLateDemo, makeDemoLate]) await assert.rejects(action(pool, real), { code: 'DEMO_ONLY' });
});
