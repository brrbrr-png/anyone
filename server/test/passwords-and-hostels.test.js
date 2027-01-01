// Passwords after the first sign-in, and hostels that only women or only men can choose.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { addHostels, HOSTELS } from '../db/hostels.js';
import { adminOverview, saveArea } from '../src/admin.js';
import { createApi } from '../src/api.js';
import { sendCode, signIn, signInWithPassword, userFromToken } from '../src/auth.js';
import { upgradeSchema } from '../src/db.js';
import { code, makeBlock, startDatabase } from './helpers.js';

let pool, stop, server, base, campus, lastCode;
const settings = { secret: 'test-secret', domains: ['college.edu'], sendEmail: async (_, c) => { lastCode = c; } };
before(async () => {
  ({ pool, stop } = await startDatabase());
  ({ rows: [campus] } = await pool.query(`INSERT INTO blocks (name) VALUES ('MIT Manipal') RETURNING *`));
  await addHostels(pool);
  server = createApi(pool, settings).listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server?.close(); server?.closeAllConnections(); await stop?.(); });

const send = (email) => sendCode(pool, settings, { email });
const enter = (email, details = {}) => signIn(pool, settings, { email, code: lastCode, ...details });
const withPassword = (email, password) => signInWithPassword(pool, settings, { email, password });
const hostel = async (name) => (await pool.query('SELECT id FROM areas WHERE block_id = $1 AND name = $2', [campus.id, name])).rows[0].id;
async function join(name, gender, more = {}) {
  await send(`${name}@college.edu`);
  return enter(`${name}@college.edu`, { password: 'mango tree 7', name, gender, blockId: campus.id, ...more });
}
async function call(token, method, path, body) {
  const response = await fetch(base + path, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
  return { status: response.status, ...(await response.json()) };
}

// ---------- Passwords ----------

test('after the first time, the password is enough and no email is sent', async () => {
  await join('asha', 'female');
  lastCode = null;
  const { token } = await withPassword(' Asha@College.edu ', 'mango tree 7');
  assert.equal((await userFromToken(pool, token)).name, 'asha');
  assert.equal(lastCode, null);
  const { rows: [{ days }] } = await pool.query(`SELECT round(extract(epoch FROM max(expires_at) - now()) / 86400)::int AS days FROM sessions`);
  assert.equal(days, 30);
});

test('a wrong password and an unknown email get the same answer', async () => {
  await join('bela', 'female');
  const answers = await Promise.all([['bela', 'Mango tree 7'], ['bela', ''], ['nobody', 'mango tree 7']].map(([name, password]) =>
    call(null, 'POST', '/login/password', { email: `${name}@college.edu`, password })));
  for (const answer of answers) assert.deepEqual(answer, { status: 400, error: 'BAD_LOGIN', message: answers[0].message });
  assert.equal((await call(null, 'POST', '/login/password', { email: 'bela@college.edu', password: { a: 1 } })).status, 400);
  assert.equal((await call(null, 'POST', '/login/password', { email: 'bela@gmail.com', password: 'mango tree 7' })).error, 'BAD_EMAIL');
});

test('30 guesses at once: only 10 count, then even the right password waits, and a new code still helps', async () => {
  await join('chetan', 'male');
  const guesses = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => withPassword('chetan@college.edu', `wrong guess ${i}`)));
  assert.equal(guesses.filter((g) => g.reason?.code === 'BAD_LOGIN').length, 10);
  assert.equal(guesses.filter((g) => g.reason?.code === 'SLOW_DOWN').length, 20);
  await assert.rejects(withPassword('chetan@college.edu', 'mango tree 7'), code('SLOW_DOWN'));
  await send('chetan@college.edu');
  assert.ok((await enter('chetan@college.edu', { password: 'banana boat 9' })).token);
  assert.ok((await withPassword('chetan@college.edu', 'banana boat 9')).token);
  for (let i = 0; i < 10; i++) await withPassword('chetan@college.edu', 'no').catch(() => {});
  await pool.query(`UPDATE password_tries SET since = now() - interval '16 minutes'`);
  assert.ok((await withPassword('chetan@college.edu', 'banana boat 9')).token, 'after 15 minutes it works again');
});

test('forgot password: a code, a new password, and every other phone is signed out', async () => {
  const { token: oldPhone } = await join('dia', 'female');
  await send('dia@college.edu');
  assert.deepEqual(await enter('dia@college.edu'), { newPassword: true });
  assert.ok((await userFromToken(pool, oldPhone)).id, 'nothing changes before there is a new password');
  const { token, created } = await enter('dia@college.edu', { password: 'banana boat 9' });
  assert.equal(created, false, 'so we do not ask again what she can lend');
  assert.equal((await userFromToken(pool, token)).name, 'dia');
  await assert.rejects(userFromToken(pool, oldPhone), code('NOT_SIGNED_IN'));
  await assert.rejects(withPassword('dia@college.edu', 'mango tree 7'), code('BAD_LOGIN'));
  await assert.rejects(enter('dia@college.edu', { password: 'third one 11' }), code('CODE_EXPIRED'), 'the code works once');
});

test('someone from before passwords uses "Forgot password" one time, and keeps the account', async () => {
  const { rows: [old] } = await pool.query(`INSERT INTO users (block_id, email, name, gender) VALUES ($1, 'old@college.edu', 'Old', 'male') RETURNING id`, [campus.id]);
  await assert.rejects(withPassword('old@college.edu', ''), code('BAD_LOGIN'));
  await send('old@college.edu');
  const { token } = await enter('old@college.edu', { password: 'mango tree 7' });
  assert.equal((await userFromToken(pool, token)).id, old.id);
});

test('weak passwords are refused, and a wrong code never sets one', async () => {
  await send('esha@college.edu');
  for (const password of ['short', '', 12345678, 'x'.repeat(101), 'Esha@college.edu']) await assert.rejects(enter('esha@college.edu', { password }), code('BAD_PASSWORD'));
  await join('farah', 'female');
  await send('farah@college.edu');
  assert.equal((await enter('farah@college.edu', { code: lastCode === '000000' ? '111111' : '000000', password: 'stolen one 1' })).wrongCode, true);
  assert.ok((await withPassword('farah@college.edu', 'mango tree 7')).token);
});

test('the database has no readable passwords, and two people with the same one look different', async () => {
  await join('gita', 'female');
  await join('hari', 'male');
  const { rows } = await pool.query('SELECT hash FROM passwords');
  assert.equal(new Set(rows.map((r) => r.hash)).size, rows.length);
  assert.ok(rows.every((r) => /^[\w-]{22}\.[\w-]{43}$/.test(r.hash)));
});

// ---------- Hostels ----------

test('23 hostels: ten for women and thirteen for men', () => {
  const women = HOSTELS.filter((h) => h.gender === 'female').map((h) => h.name);
  assert.deepEqual(women, [1, 2, 3, 4, 7, 8, 12, 13, 21, 22].map((n) => `Block ${n}`));
  assert.equal(HOSTELS.length, 23);
});

test('a new student sees each hostel with who it is for, and cannot join one for the other gender', async () => {
  await send('ira@college.edu');
  const { blocks } = await enter('ira@college.edu');
  assert.deepEqual(blocks.find((b) => b.id === campus.id).areas.map(({ name, gender }) => ({ name, gender })), HOSTELS);
  await enter('ira@college.edu', { password: 'mango tree 7', name: 'Ira', gender: 'female', blockId: campus.id, areaId: await hostel('Block 5') });
  await join('jay', 'male', { areaId: await hostel('Block 5') });
  const lives = async (email) => (await pool.query('SELECT a.name FROM users u LEFT JOIN areas a ON a.id = u.area_id WHERE email = $1', [email])).rows[0].name;
  assert.equal(await lives('ira@college.edu'), null);
  assert.equal(await lives('jay@college.edu'), 'Block 5');
});

test('over the web: people see and choose only their hostels, and cannot switch their gender', async () => {
  const { token } = await join('kiran', 'female', { areaId: await hostel('Block 12') });
  const me = async () => call(token, 'GET', '/home');
  assert.equal((await me()).areas.length, 10);
  assert.equal((await me()).me.areaId, await hostel('Block 12'));
  assert.equal((await call(token, 'PATCH', '/me', { areaId: await hostel('Block 6') })).status, 400);
  assert.equal((await call(token, 'POST', '/asks', { typeId: 1, minutes: 60, areaId: await hostel('Block 6') })).status, 400);
  assert.equal((await call(token, 'PATCH', '/me', { quiet: true })).ok, true);
  assert.equal((await me()).me.areaId, await hostel('Block 12'), 'other changes leave it alone');
  assert.equal((await call(token, 'PATCH', '/me', { gender: 'male' })).error, 'GENDER_SET');
  assert.equal((await call(token, 'PATCH', '/me', { gender: 'female' })).ok, true, 'the same answer again is fine');
  assert.equal((await me()).me.gender, 'female');
  assert.equal((await me()).areas.length, 10);
});

test('an account without a gender answers once', async () => {
  const { token } = await join('sam', 'male');
  await pool.query(`UPDATE users SET gender = NULL, area_id = $1 WHERE email = 'sam@college.edu'`, [await hostel('Block 12')]);
  // Two different answers at the same moment: one of them counts, and the hostel fits it.
  await Promise.all(['male', 'female'].map((gender) => call(token, 'PATCH', '/me', { gender })));
  const { me } = await call(token, 'GET', '/home');
  assert.equal(me.areaId, me.gender === 'female' ? await hostel('Block 12') : null);
  assert.equal((await call(token, 'PATCH', '/me', { gender: me.gender === 'male' ? 'female' : 'male' })).error, 'GENDER_SET');
});

test('only an admin of the same campus can correct a gender, and never their own', async () => {
  const student = await join('noor', 'female', { areaId: await hostel('Block 12') }), admin = await join('head', 'female');
  const correct = (token, email) => call(token, 'POST', '/admin/gender', { email, gender: 'male' });
  await pool.query(`UPDATE users SET discreet_helper = true WHERE email = 'noor@college.edu'`);
  assert.equal((await correct(admin.token, 'noor@college.edu')).error, 'ADMIN_ONLY');
  await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'head@college.edu'`);
  assert.equal((await correct(admin.token, 'head@college.edu')).error, 'OWN_CASE');
  const { admin: stranger } = await makeBlock(pool);
  assert.equal((await correct(admin.token, stranger.email)).error, 'NOT_FOUND');
  assert.equal((await correct(admin.token, 'Noor@college.edu')).name, 'noor');
  const { me, areas } = await call(student.token, 'GET', '/home');
  assert.deepEqual([me.gender, me.areaId, me.discreetHelper, areas.length], ['male', null, false, 13]);
});

test('the list is added once: an admin sees all of it, and what they change stays after a restart', async () => {
  const { rows: [admin] } = await pool.query(`INSERT INTO users (block_id, email, name, role, gender) VALUES ($1, 'boss@college.edu', 'Boss', 'admin', 'female') RETURNING id`, [campus.id]);
  await saveArea(pool, { adminId: admin.id, areaId: await hostel('Block 23'), name: '' });
  await saveArea(pool, { adminId: admin.id, name: 'Guest house' });
  await saveArea(pool, { adminId: admin.id, name: 'Block 24', gender: 'male' });
  await upgradeSchema(pool);
  await addHostels(pool);
  const { areas } = await adminOverview(pool, admin.id);
  assert.equal(areas.length, 24);
  assert.ok(!areas.some((a) => a.name === 'Block 23'));
  assert.equal(areas.find((a) => a.name === 'Guest house').gender, null);
});

test('a hostel that an admin typed before gets its gender, and other campuses get nothing', async () => {
  const { rows: [other] } = await pool.query(`INSERT INTO blocks (name) VALUES ('manipal two') RETURNING id`);
  await pool.query(`INSERT INTO areas (block_id, name) VALUES ($1, 'block 3')`, [other.id]);
  const { block } = await makeBlock(pool);
  await addHostels(pool);
  const count = async (id) => (await pool.query('SELECT gender FROM areas WHERE block_id = $1', [id])).rows.filter((a) => a.gender).length;
  assert.deepEqual([await count(other.id), await count(block.id)], [23, 0]);
});
