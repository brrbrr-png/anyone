// Live updates, and what happens when one of two servers is killed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { startDatabase } from './helpers.js';

let pool, stop, url;
const running = new Set();
before(async () => {
  ({ pool, stop } = await startDatabase());
  url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${(await pool.query('SELECT current_database() AS name')).rows[0].name}`;
});
after(async () => {
  for (const server of running) { server.kill('SIGKILL'); await once(server, 'exit'); }
  await stop?.();
});

// A real server in its own process, so that it can really be killed.
async function startServer() {
  const child = spawn(process.execPath, ['server.js'], { stdio: ['ignore', 'pipe', 'ignore'], cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, DATABASE_URL: url.href, PORT: '0', APP_SECRET: 'a-long-enough-secret', COLLEGE_DOMAINS: 'college.edu' } });
  running.add(child);
  child.once('exit', () => running.delete(child));
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  await until(() => /port \d+/.test(output), 'the server to start');
  const port = output.match(/port (\d+)/)[1];
  const call = async (token, method, path, body) => (await fetch(`http://localhost:${port}/api${path}`, { method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } })).json();
  return { child, call, listen: (token) => listen(port, token) };
}

// Follows the live stream of one phone.
async function listen(port, token) {
  const closing = new AbortController();
  const response = await fetch(`http://localhost:${port}/api/live`, { headers: { Authorization: `Bearer ${token}` }, signal: closing.signal });
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  const phone = { changes: 0, text: '', close: () => closing.abort() };
  (async () => { for await (const chunk of response.body) {
    phone.text += new TextDecoder().decode(chunk);
    phone.changes = phone.text.split('data: changed').length - 1;
  } })().catch(() => {});
  return phone;
}

async function until(check, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (await check()) return;
  assert.fail(`Waited too long for: ${what}`);
}

test('a phone on server 2 hears at once what happened on server 1, and strangers hear nothing', async () => {
  const [one, two] = await Promise.all([startServer(), startServer()]);
  const [demo, other] = [await one.call(null, 'POST', '/demo'), await one.call(null, 'POST', '/demo')];
  const [helper, stranger] = [await two.listen(demo.phones[1].token), await two.listen(other.phones[1].token)];
  await one.call(demo.phones[0].token, 'POST', '/asks', { typeId: demo.typeId, minutes: 60 });
  await until(() => helper.changes >= 1, 'the live update', 1000);
  assert.equal(stranger.changes, 0);
  assert.ok(!/Iron|Asha/.test(helper.text), 'only a signal, no private data');
  helper.close(); stranger.close();
  for (const server of [one, two]) { server.child.kill('SIGKILL'); await once(server.child, 'exit'); }
});

test('server 1 is killed in the middle of a request: server 2 carries on with it', async () => {
  const [one, two] = await Promise.all([startServer(), startServer()]);
  const demo = await one.call(null, 'POST', '/demo');
  const [borrower, ...helpers] = demo.phones.map((p) => p.token);
  await one.call(borrower, 'POST', '/asks', { typeId: demo.typeId, minutes: 60 });
  one.child.kill('SIGKILL');
  await once(one.child, 'exit');

  const { incoming: [question] } = await two.call(helpers[0], 'GET', '/home');
  const { bookingId } = await two.call(helpers[0], 'POST', `/asks/${question.id}/accept`);
  assert.ok(bookingId);
  // The timers carry on as well. We pretend that the pickup time is over.
  const timeIsOver = () => pool.query(`UPDATE bookings SET collect_by = now() - interval '1 second' WHERE id = $1`, [bookingId]);
  const borrowing = async () => (await two.call(borrower, 'GET', '/home')).borrowing;
  await timeIsOver();
  await until(async () => (await borrowing())[0].handoverAsked, 'the question by server 2');
  await timeIsOver();
  await until(async () => (await borrowing()).length === 0, 'the release by server 2');
  two.child.kill('SIGKILL');
  await once(two.child, 'exit');
});

test('the live connection to the database breaks: it comes back, and phones are told to look again', async () => {
  const server = await startServer();
  const demo = await server.call(null, 'POST', '/demo');
  const phone = await server.listen(demo.phones[0].token);
  await pool.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND query LIKE 'LISTEN%'`);
  await until(() => phone.changes === 1, 'the signal after the repair');
  await server.call(demo.phones[0].token, 'POST', '/asks', { typeId: demo.typeId, minutes: 60 });
  await until(() => phone.changes >= 2, 'a normal update');
  phone.close();
});

test('the late-item demo through a real server: the phones see the chain happen', async () => {
  const server = await startServer();
  const demo = await server.call(null, 'POST', '/demo');
  const [asha, first, second, ravi] = demo.phones;
  const from = async (phone) => (await server.call(phone.token, 'GET', '/home')).borrowing[0]?.person;
  await server.call(asha.token, 'POST', '/demo/bookings');
  assert.deepEqual([await from(asha), await from(ravi)], [first.name, second.name]);
  const phone = await server.listen(asha.token);
  await server.call(asha.token, 'POST', '/demo/late');
  // Every phone on screen gets its own question, and taps yes.
  for (const person of demo.phones) {
    let plan;
    await until(async () => { ({ plans: [plan] } = await server.call(person.token, 'GET', '/home')); return plan; }, `the question for ${person.name}`, 4000);
    assert.equal(await from(asha), first.name, 'nothing has moved yet');
    await server.call(person.token, 'POST', `/plans/${plan.planId}/answer`, { bookingId: plan.bookingId, yes: true });
  }
  assert.deepEqual([await from(asha), await from(ravi)], [second.name, first.name]);
  assert.ok(phone.changes >= 1);
  phone.close();
  assert.equal((await server.call(asha.token, 'POST', '/demo/bookings')).error, 'ALREADY_READY');
});
