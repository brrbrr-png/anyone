// The page where everyone on the campus can see what people need now, and can say "I have this".
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { reportAsk, reportPerson } from '../src/admin.js';
import { acceptAsk, answerOffer, cancelAsk, createAsk, openRequests, seeAsk } from '../src/asks.js';
import { helperFellThrough } from '../src/bookings.js';
import { home } from '../src/home.js';
import { myItems } from '../src/items.js';
import { code, makeBlock, pingsOf, releaseTogether, row, startDatabase } from './helpers.js';

let pool, stop;
before(async () => { ({ pool, stop } = await startDatabase()); });
after(() => stop());

const board = async (person) => openRequests(pool, await row(pool, 'users', person.id));
const offer = (askId, person, place = null) => acceptAsk(pool, { askId, userId: person.id, place });
const reply = (b, askId, helper, yes = true) => answerOffer(pool, { askId, userId: b.asha.id, helperId: helper.id, yes });
async function openAsk(options) {
  const b = await makeBlock(pool, options), ravi = await b.addUser('ravi');
  const { id } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60, note: 'a large one', place: 'Library' });
  return { b, ravi, id };
}

test('everyone on the campus sees it, without a name. The borrower and other campuses do not', async () => {
  const { b, ravi, id } = await openAsk({ helpers: 1 });
  const [seen] = await board(ravi);
  assert.deepEqual([seen.id, seen.note, seen.mine], [id, 'a large one', null]);
  assert.ok(!JSON.stringify(seen).includes('asha'));
  assert.equal((await home(pool, 'secret-secret-secret', await row(pool, 'users', ravi.id))).openRequests, 1);
  assert.deepEqual(await board(b.asha), []);
  const other = await makeBlock(pool);
  assert.deepEqual(await board(other.asha), []);
  await assert.rejects(offer(id, other.asha), code('NOT_ASKED'));
  await assert.rejects(seeAsk(pool, { askId: id, userId: other.asha.id }), code('NOT_ASKED'));
});

test('private items are never shown, and nobody can offer one without being asked', async () => {
  const b = await makeBlock(pool), ravi = await b.addUser('ravi');
  await pool.query('UPDATE item_types SET discreet = true WHERE id = $1', [b.type.id]);
  const { id } = await createAsk(pool, b.asha.id, { typeId: b.type.id, minutes: 60 });
  assert.deepEqual(await board(ravi), []);
  await assert.rejects(offer(id, ravi), code('NOT_ASKED'));
  await assert.rejects(reportAsk(pool, { askId: id, reporterId: ravi.id, reason: 'rude' }), code('NOT_ASKED'));
});

test('someone who never listed the item offers it: the item is added, and the borrower decides', async () => {
  const { b, ravi, id } = await openAsk({ helpers: 0 });
  assert.equal((await seeAsk(pool, { askId: id, userId: ravi.id })).listed, false);
  assert.deepEqual(await offer(id, ravi, 'Canteen'), { accepted: false, offered: true });
  assert.deepEqual(await offer(id, ravi), { accepted: false, offered: true }, 'a second tap changes nothing');
  assert.equal((await myItems(pool, ravi.id)).length, 1);
  const { bookingId } = await reply(b, id, ravi);
  assert.equal((await row(pool, 'bookings', bookingId)).place, 'Canteen');
  assert.deepEqual(await board(ravi), []);
});

test('an offer never beats a person whom we asked, and 10 offers at once give one loan', async () => {
  const { b, id } = await openAsk({ helpers: 1 });
  const people = [];
  for (let i = 0; i < 10; i++) people.push(await b.addUser(`friend${i}`));
  await Promise.all(people.map((p) => offer(id, p)));
  const results = await releaseTogether(pool, 'asks', id, [
    () => offer(id, b.owners[0]), ...people.slice(0, 5).map((p) => () => reply(b, id, p))]);
  assert.equal(results.filter((r) => r.value?.accepted || r.value?.bookingId).length, 1);
  assert.equal((await pool.query('SELECT 1 FROM bookings WHERE ask_id = $1', [id])).rowCount, 1);
  assert.ok(!Object.values(await pingsOf(pool, id)).includes('offered'), 'nobody is left waiting');
});

test('after a "no, thanks" the same person cannot offer again, also when the search starts again', async () => {
  const { b, ravi, id } = await openAsk({ helpers: 1 });
  await offer(id, ravi);
  await reply(b, id, ravi, false);
  await assert.rejects(offer(id, ravi), code('TOO_LATE'));
  assert.deepEqual(await board(ravi), []);
  const { bookingId } = await offer(id, b.owners[0]);
  await helperFellThrough(pool, { bookingId, userId: b.owners[0].id });
  assert.equal((await pingsOf(pool, id))[ravi.id], 'refused');
});

test('three open offers for one person, and none for a blocked person or a closed request', async () => {
  const b = await makeBlock(pool, { helpers: 0 }), ravi = await b.addUser('ravi'), asks = [];
  for (let i = 0; i < 4; i++) asks.push((await createAsk(pool, (await b.addUser(`asker${i}`)).id, { typeId: b.type.id, minutes: 60 })).id);
  for (const id of asks.slice(0, 3)) await offer(id, ravi);
  await assert.rejects(offer(asks[3], ravi), code('TOO_MANY'));

  const rude = await b.addUser('rude');
  await pool.query('UPDATE users SET blocked = true WHERE id = $1', [rude.id]);
  await assert.rejects(offer(asks[3], rude), code('NOT_ASKED'));

  const { b: c, ravi: late, id } = await openAsk({ helpers: 0 });
  await cancelAsk(pool, { askId: id, userId: c.asha.id });
  assert.deepEqual(await offer(id, late), { accepted: false, reason: 'cancelled' });
  assert.deepEqual(await seeAsk(pool, { askId: id, userId: late.id }), { id, status: 'cancelled' });
});

test('both sides can report: the reader a rude request, the borrower a fake offer', async () => {
  const { b, ravi, id } = await openAsk({ helpers: 0 });
  await reportAsk(pool, { askId: id, reporterId: ravi.id, reason: 'rude' });
  const fake = await b.addUser('fake'), reportFake = () => reportPerson(pool, { reporterId: b.asha.id, reportedId: fake.id, reason: 'fake' });
  await assert.rejects(reportFake(), code('CANNOT_REPORT')); // they have nothing to do with each other yet
  await offer(id, fake);
  await reportFake();
});
