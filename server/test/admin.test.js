import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { adminOverview, adminRelease, blockPerson, dismissReport, reportPerson } from '../src/admin.js';
import { acceptAsk, createAsk } from '../src/asks.js';
import { bookAhead } from '../src/bookings.js';
import { code, makeBlock, pingsOf, row, soon, startDatabase } from './helpers.js';

let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop?.());

const ask = (b) => createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
const report = (from, about) => reportPerson(pool, { reporterId: from.id, reportedId: about.id, reason: 'Was rude' });

test('you can report only people you have dealt with, once at a time', async () => {
  const b = await makeBlock(pool);
  const stranger = await b.addUser('stranger');
  await ask(b);
  await assert.rejects(report(stranger, b.asha), code('CANNOT_REPORT'));
  await assert.rejects(report(b.asha, b.asha), code('BAD_INPUT'));
  await report(b.owners[0], b.asha);
  await assert.rejects(report(b.owners[0], b.asha), code('CANNOT_REPORT'));
});

test('an admin sees and handles only their own block', async () => {
  const b = await makeBlock(pool), other = await makeBlock(pool);
  await ask(b);
  const { id } = await report(b.owners[0], b.asha);
  assert.equal((await adminOverview(pool, b.admin.id)).reports.length, 1);
  assert.equal((await adminOverview(pool, other.admin.id)).reports.length, 0);
  await assert.rejects(adminOverview(pool, b.asha.id), code('ADMIN_ONLY'));
  await assert.rejects(dismissReport(pool, { reportId: id, adminId: other.admin.id }), code('ADMIN_ONLY'));
  await assert.rejects(blockPerson(pool, { userId: b.asha.id, adminId: other.admin.id }), code('ADMIN_ONLY'));
  await dismissReport(pool, { reportId: id, adminId: b.admin.id });
  assert.equal((await adminOverview(pool, b.admin.id)).reports.length, 0);
});

test('blocking a helper finds the borrower someone else', async () => {
  const b = await makeBlock(pool, { helpers: 2 });
  const { id, asked } = await ask(b);
  const { bookingId } = await acceptAsk(pool, { askId: id, userId: asked[0] });
  await blockPerson(pool, { userId: asked[0], adminId: b.admin.id });
  assert.equal((await row(pool, 'bookings', bookingId)).status, 'released');
  assert.equal((await row(pool, 'asks', id)).status, 'open');
  assert.equal((await pingsOf(pool, id))[asked[1]], 'waiting');
  await assert.rejects(acceptAsk(pool, { askId: id, userId: asked[0] }), code('NOT_ASKED'));
});

test('blocking a borrower ends their request and frees what they booked', async () => {
  const b = await makeBlock(pool);
  const { id } = await ask(b);
  const { bookingId } = await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(300), to: soon(360) });
  await blockPerson(pool, { userId: b.asha.id, adminId: b.admin.id });
  assert.equal((await row(pool, 'asks', id)).status, 'cancelled');
  assert.equal((await row(pool, 'bookings', bookingId)).status, 'cancelled');
  await assert.rejects(ask(b), code('BLOCKED'));
});

test('an admin can free an item that is waiting for pickup', async () => {
  const b = await makeBlock(pool);
  const { bookingId } = await bookAhead(pool, b.asha.id, { itemId: b.items[0].id, from: soon(60), to: soon(120) });
  const free = (admin) => adminRelease(pool, { bookingId, adminId: admin.id, note: 'Needed for an event' });
  await assert.rejects(free(b.asha), code('ADMIN_ONLY'));
  await free(b.admin);
  const { bookings } = await adminOverview(pool, b.admin.id);
  assert.equal(bookings.length, 0);
});
