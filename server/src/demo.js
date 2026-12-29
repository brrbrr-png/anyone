// A private practice block for every visitor, so two judges never get in each other's way.
import { createSampleBlock } from '../db/sample-block.js';
import { createSession } from './auth.js';
import { transaction } from './db.js';
import { fail } from './rules.js';

const SPEEDUP = 4;             // 2 minutes become 30 seconds: quick, but with enough time to read
const LATE_ITEM = 'HDMI cable'; // used to show what happens when an item is late
const SHOWN_ITEM = 'Iron';     // only the helpers on screen own one, so the visitor sees everyone who is asked

export async function createDemo(pool) {
  const { block, users, types } = await createSampleBlock(pool, { name: 'Demo Block', students: 40, speedup: SPEEDUP });
  // The sample block gives its club items to the second and third students, so they are helpers here.
  const [admin, helper1, helper2, borrower, helper3] = users;
  const helpers = [helper1, helper2, helper3];
  const typeId = types.find((t) => t.name === SHOWN_ITEM).id;

  return transaction(pool, async (db) => {
    await db.query('DELETE FROM items WHERE type_id = $1 AND owner_id = ANY($2)', [typeId, users.map((u) => u.id)]);
    for (const helper of helpers) await db.query('INSERT INTO items (type_id, owner_id) VALUES ($1, $2)', [typeId, helper.id]);
    const phone = async (user, role) => ({ name: user.name, role, token: await createSession(db, user.id, 1) });
    return {
      blockId: block.id, typeId, speedup: SPEEDUP, students: users.length,
      lateTypeId: types.find((t) => t.name === LATE_ITEM).id,
      phones: [await phone(borrower, 'borrower'), ...await Promise.all(helpers.map((h) => phone(h, 'helper')))],
      admin: await phone(admin, 'admin'),
    };
  });
}

// Nobody answers: moves the visitor's open request two hours on. Everything after that is the normal app.
export async function skipDemoTime(pool, user) {
  const { rowCount } = await pool.query(
    `UPDATE asks SET quiet_since = now() - interval '2 hours', quiet_until = now(), next_round_at = now(), still_asked = false
     WHERE asker_id = $1 AND status = 'open' AND (SELECT demo FROM blocks WHERE id = $2)`, [user.id, user.block_id]);
  if (!rowCount) fail('NOT_READY', 'First ask for an item.');
}

// ---------- When an item is late ----------
//
// Three cables: A and C belong to the first helper, B to the second.
//   A  is out, and Asha (the borrower) has it next, for two hours
//   B  is booked by Ravi (the third helper) for the first hour
//   C  is free for the first hour only, because someone else has it after that
// When A is late, Asha needs B, because C isn't free long enough. So the app asks four people: Asha and Ravi
// if they agree to move, and both helpers if they can lend B and C. After four yeses, Ravi has C and Asha has B.

async function demoPeople(db, user) {
  const { rowCount } = await db.query('SELECT 1 FROM blocks WHERE id = $1 AND demo FOR UPDATE', [user.block_id]);
  if (!rowCount) fail('DEMO_ONLY', 'This only works in the demo.');
  const { rows } = await db.query('SELECT id FROM users WHERE block_id = $1 ORDER BY id LIMIT 7', [user.block_id]);
  const [, first, second, asha, ravi, borrower, later] = rows.map((r) => r.id);
  const { rows: [{ id: typeId }] } = await db.query('SELECT id FROM item_types WHERE name = $1', [LATE_ITEM]);
  return { first, second, asha, ravi, borrower, later, typeId };
}

const lateLoan = async (db, { borrower, typeId }) => (await db.query(
  `SELECT b.id FROM bookings b JOIN items i ON i.id = b.item_id
   WHERE b.borrower_id = $1 AND i.type_id = $2 AND b.status = 'out'`, [borrower, typeId])).rows[0];

// Puts the bookings in place, so the visitor can see them before anything goes wrong.
export function prepareLateDemo(pool, user) {
  return transaction(pool, async (db) => {
    const people = await demoPeople(db, user);
    const { first, second, asha, ravi, borrower, later, typeId } = people;
    const { rowCount: before } = await db.query(
      `SELECT 1 FROM bookings b JOIN items i ON i.id = b.item_id JOIN users u ON u.id = i.owner_id WHERE i.type_id = $1 AND u.block_id = $2`,
      [typeId, user.block_id]);
    if (before) fail('ALREADY_READY', 'This demo is already set up. Start again for a new one.');

    await db.query('UPDATE items SET active = false WHERE type_id = $1 AND owner_id IN (SELECT id FROM users WHERE block_id = $2)', [typeId, user.block_id]);
    const item = async (owner) => (await db.query(
      `INSERT INTO items (type_id, owner_id, model, bookable) VALUES ($1, $2, '2 m', true) RETURNING id`, [typeId, owner])).rows[0].id;
    const [a, b, c] = [await item(first), await item(second), await item(first)];
    const book = async (itemId, person, from, to, status, anyUnit) => (await db.query(
      `INSERT INTO bookings (item_id, borrower_id, during, collect_by, status, any_unit)
       SELECT $1, $2, tstzrange(at + make_interval(mins => $3), at + make_interval(mins => $4)),
         at + make_interval(mins => $3 + 10), $5, $6 FROM (SELECT now() AS at) t RETURNING id`,
      [itemId, person, from, to, status, anyUnit])).rows[0].id;
    const late = await book(a, borrower, -30, 30, 'out', false);
    const yours = await book(a, asha, 60, 180, 'held', true);
    const other = await book(b, ravi, 60, 120, 'held', true);
    await book(c, later, 120, 180, 'held', false);
    return { typeId, late, yours, other };
  });
}

// Moves the return time of the cable that is out to now. Everything after that is the normal app.
export function makeDemoLate(pool, user) {
  return transaction(pool, async (db) => {
    const loan = await lateLoan(db, await demoPeople(db, user));
    if (!loan) fail('NOT_READY', 'Set up the bookings first, or start again for a new demo.');
    await db.query('UPDATE bookings SET during = tstzrange(lower(during), now()) WHERE id = $1', [loan.id]);
    return { late: loan.id };
  });
}
