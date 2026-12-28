import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApi } from '../src/api.js';
import { startDatabase } from './helpers.js';

let pool, stop, server, base;
const alerts = [];
before(async () => {
  ({ pool, stop } = await startDatabase());
  const settings = { secret: 'test-secret', domains: ['college.edu'], sendEmail: async () => {}, sendPush: async (phone, message) => { alerts.push(message); }, vapidPublicKey: 'public' };
  server = createApi(pool, settings).listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server?.close(); server?.closeAllConnections(); await stop?.(); });

async function call(token, method, path, body) {
  const response = await fetch(base + path, { method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
  return { status: response.status, ...(await response.json().then((data) => (Array.isArray(data) ? { list: data } : data))) };
}
const newDemo = async () => {
  const demo = await call(null, 'POST', '/demo');
  return { ...demo, borrower: demo.phones[0].token, helpers: demo.phones.slice(1).map((p) => p.token) };
};

test('the whole journey over the web: ask, two yeses at once, code, return', async () => {
  const { typeId, borrower, helpers } = await newDemo();
  assert.equal((await call(borrower, 'POST', '/asks', { typeId, minutes: 60 })).asked, 3);
  const { incoming: [request] } = await call(helpers[0], 'GET', '/home');
  assert.equal(request.item, 'Iron');

  const answers = await Promise.all(helpers.map((h) => call(h, 'POST', `/asks/${request.id}/accept`)));
  assert.equal(answers.filter((a) => a.accepted).length, 1);
  const winner = helpers[answers.findIndex((a) => a.accepted)];
  for (const helper of helpers) assert.equal((await call(helper, 'GET', '/home')).incoming.length, 0);

  const { borrowing: [booking] } = await call(borrower, 'GET', '/home');
  assert.match(booking.code, /^\d{4}$/);
  assert.ok(booking.room);
  const { lending: [loan] } = await call(winner, 'GET', '/home');
  assert.equal(loan.id, booking.id);
  assert.equal(loan.code, undefined, 'the owner never receives the code from the server');

  assert.equal((await call(winner, 'POST', `/bookings/${booking.id}/hand-over`, { code: booking.code })).handedOver, true);
  assert.equal((await call(borrower, 'POST', `/bookings/${booking.id}/returned`)).status, 403);
  assert.equal((await call(winner, 'POST', `/bookings/${booking.id}/returned`)).ok, true);
  assert.equal((await call(borrower, 'GET', '/home')).borrowing.length, 0);
});

test('booking ahead over the web, with a clash', async () => {
  const { borrower, helpers } = await newDemo();
  const item = (await call(borrower, 'GET', '/bookable')).list.find((i) => i.club === 'Robotics Club');
  const at = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();
  assert.ok((await call(borrower, 'POST', '/bookings', { itemId: item.id, from: at(2), to: at(4) })).bookingId);
  const clash = await call(helpers[0], 'POST', '/bookings', { itemId: item.id, from: at(3), to: at(5) });
  assert.equal(clash.status, 409);
  assert.equal(clash.error, 'ALREADY_BOOKED');
  assert.ok(Date.parse(clash.nextFree) >= Date.parse(at(3.9)));
  const { taken } = (await call(helpers[0], 'GET', '/bookable')).list.find((i) => i.id === item.id);
  assert.deepEqual(Object.keys(taken[0]), ['from', 'to'], 'it never says who booked it');
});

test('booking a type over the web', async () => {
  const { borrower } = await newDemo();
  const { typeId } = (await call(borrower, 'GET', '/bookable')).list.find((i) => i.club === 'Film Club');
  const time = { from: new Date(Date.now() + 3_600_000).toISOString(), to: new Date(Date.now() + 7_200_000).toISOString() };
  const { bookingId } = await call(borrower, 'POST', '/bookings', { typeId, ...time });
  assert.ok(bookingId);
  const mine = (await call(borrower, 'GET', '/home')).borrowing.find((k) => k.id === bookingId);
  assert.equal(mine.moved, false);
  assert.equal((await call(borrower, 'POST', '/bookings', { typeId: 'x', ...time })).error, 'BAD_INPUT');
});

test('the owner switches bookings off for one item over the web', async () => {
  const { borrower, helpers } = await newDemo();
  const { typeId } = (await call(borrower, 'GET', '/bookable')).list[0];
  const { id } = await call(helpers[0], 'POST', '/items', { typeId, bookable: true });
  assert.deepEqual(await call(helpers[0], 'PATCH', `/items/${id}`, { bookable: false }), { status: 200, id, bookable: false, model: '', note: '' });
  assert.ok(!(await call(borrower, 'GET', '/bookable')).list.some((i) => i.id === id));
  assert.equal((await call(borrower, 'PATCH', `/items/${id}`, { bookable: true })).status, 404);
  assert.equal((await call(helpers[0], 'PATCH', `/items/${id}`, {})).status, 400);
});

test('request, yes, model and away dates over the web', async () => {
  const { borrower, helpers: [owner, other] } = await newDemo();
  const { list: types } = await call(borrower, 'GET', '/item-types');
  const typeId = types.find((t) => t.name === 'Lab coat').id, model = 'Size XXXL';
  const { id } = await call(owner, 'POST', '/items', { typeId, model, bookable: true });
  const at = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();
  const { bookingId, confirmed } = await call(borrower, 'POST', '/bookings', { typeId, model, from: at(2), to: at(4) });
  assert.equal(confirmed, false);
  const loan = async () => (await call(owner, 'GET', '/home')).lending.find((k) => k.id === bookingId);
  assert.deepEqual([(await loan()).confirmed, (await loan()).model], [false, model]);
  assert.equal((await call(other, 'POST', `/bookings/${bookingId}/confirm`)).status, 403);
  assert.equal((await call(owner, 'POST', `/bookings/${bookingId}/confirm`)).ok, true);
  assert.equal((await loan()).confirmed, true);

  assert.equal((await call(owner, 'PATCH', '/me', { awayUntil: at(48) })).ok, true);
  assert.ok((await call(owner, 'GET', '/home')).me.awayUntil);
  assert.equal((await call(owner, 'PATCH', '/me', { quiet: false })).ok, true);
  assert.ok((await call(owner, 'GET', '/home')).me.awayUntil, 'other switches leave it alone');
  assert.equal((await call(borrower, 'POST', '/bookings', { itemId: id, from: at(5), to: at(6) })).error, 'ALREADY_BOOKED');
  await call(owner, 'PATCH', '/me', { awayUntil: null });
  assert.equal((await call(owner, 'GET', '/home')).me.awayUntil, null);
  assert.equal((await call(borrower, 'POST', '/plans/999999/answer', { bookingId, yes: true })).status, 404);
});

test('you must be signed in, and one demo block cannot touch another', async () => {
  for (const [method, path] of [['GET', '/home'], ['POST', '/asks'], ['GET', '/admin'], ['POST', '/push']]) {
    assert.equal((await call(null, method, path)).status, 401);
    assert.equal((await call('made-up-token', method, path)).status, 401);
  }
  const one = await newDemo(), two = await newDemo();
  const ask = await call(one.borrower, 'POST', '/asks', { typeId: one.typeId });
  assert.equal((await call(two.helpers[0], 'POST', `/asks/${ask.id}/accept`)).status, 403);
  assert.equal((await call(two.borrower, 'POST', `/asks/${ask.id}/cancel`)).status, 403);
  assert.equal((await call(one.borrower, 'GET', '/admin')).status, 403);
  assert.equal((await call(one.admin.token, 'GET', '/admin')).status, 200);
});

test('bad input gets a clear answer, never a crash', async () => {
  const { borrower, typeId } = await newDemo();
  const bad = [
    ['POST', '/asks', {}], ['POST', '/asks', { typeId: 999999 }], ['POST', '/asks', { typeId, minutes: 1 }], ['POST', '/asks', { typeId, minutes: 'x' }],
    ['POST', '/asks', { typeId: [typeId] }], ['POST', '/asks/abc/accept'], ['POST', '/asks/99999999999/accept'],
    ['POST', '/bookings', { itemId: 1, from: 'x', to: 'y' }], ['POST', '/bookings', { itemId: 1, from: { a: 1 }, to: 5 }],
    ['PATCH', '/me', { quiet: 'yes' }], ['PATCH', '/me', { awayUntil: 'soon' }], ['PATCH', '/me', { awayUntil: '2020-01-01' }], ['POST', '/plans/1/answer', { bookingId: 1, yes: 'yes' }], ['POST', '/push', { endpoint: 'https://localhost/x' }], ['POST', '/login', { email: {}, code: 5 }],
  ];
  for (const [method, path, body] of bad) {
    const { status, message } = await call(borrower, method, path, body);
    assert.equal(status, 400, `${method} ${path} ${JSON.stringify(body)}`);
    assert.ok(message);
  }
  const broken = await fetch(`${base}/login`, { method: 'POST', body: '{oops', headers: { 'Content-Type': 'application/json' } });
  assert.equal(broken.status, 400);
  assert.equal((await call(borrower, 'GET', '/nothing-here')).status, 404);
});

test('my list, the quiet switch and test alerts', async () => {
  const { borrower, helpers, typeId } = await newDemo();
  const { id } = await call(borrower, 'POST', '/items', { typeId, bookable: true });
  assert.ok((await call(borrower, 'GET', '/items')).list.some((i) => i.id === id && i.bookable));
  assert.equal((await call(helpers[0], 'DELETE', `/items/${id}`)).status, 404);
  assert.equal((await call(borrower, 'DELETE', `/items/${id}`)).ok, true);

  await call(helpers[0], 'PATCH', '/me', { quiet: true });
  assert.equal((await call(borrower, 'POST', '/asks', { typeId })).asked, 2);

  await call(borrower, 'POST', '/push', { endpoint: 'https://fcm.googleapis.com/fcm/send/1', keys: { p256dh: 'a', auth: 'b' } });
  assert.equal((await call(borrower, 'POST', '/push/test')).phones, 1);
  assert.match(alerts.at(-1), /Alerts are working/);
});
