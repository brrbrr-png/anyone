// Asks people before their bookings move. The planner finds the moves, and here everyone gets a question:
// each student whose booking would move, and each new owner. While they think, the units are kept free.
//   everyone says yes            all moves are saved together, or none are
//   someone says no or nothing   nothing changes, and we look for another plan without them
import { forgetChat } from './chat.js';
import { logEvent, transaction } from './db.js';
import { findPlan, fits, NEEDS_UNIT, OWNER_OUT, takeTurn, usableUnits } from './planner.js';
import { ANSWER_MINUTES, fail, NEVER_WITH } from './rules.js';

const HOURS_AHEAD = 6;       // if an item is late, later bookings can wait, because it may still come back
const NOTICE_MINUTES = 30;   // nobody else is asked to move this close to their start time
const MAX_ANSWER_MINUTES = 120;
const RETRY_SECONDS = 60;    // how long to wait after finding no plan

// Someone said no to this move, or let the time run out. Compares one row of plan_moves (m) with its plan (p).
const NO = (answer) => `(NOT m.${answer} OR (p.status = 'timeout' AND m.${answer} IS NULL))`;
const IN_PLAN = `EXISTS (SELECT 1 FROM plan_moves m JOIN plans p ON p.id = m.plan_id WHERE m.booking_id = b.id AND p.status = 'asking')`;

// ---------- Making a plan ----------

// Finds every booking that needs another unit and asks people about the best plan. Returns how many plans it made.
// There is no separate to-do list: what needs repair is worked out from the bookings, so a restart loses nothing.
// If the start is too close to ask everyone, we leave it: at the start time a new "need it now" search begins.
export async function repairDue(pool, onError = console.error) {
  const { rows } = await pool.query(
    `SELECT b.id, i.type_id, u.block_id FROM bookings b JOIN items i ON i.id = b.item_id JOIN users u ON u.id = i.owner_id
     WHERE b.status = 'held' AND b.any_unit AND (lower(b.during) <= now() + make_interval(hours => $1) OR ${OWNER_OUT})
       AND lower(b.during) > now() + make_interval(mins => $2) AND b.repair_at <= now() AND ${NEEDS_UNIT} AND NOT ${IN_PLAN}
     ORDER BY lower(b.during), b.id`, [HOURS_AHEAD, ANSWER_MINUTES]);
  let plans = 0;
  for (const booking of rows) {
    // One booking that goes wrong must not hold up the others.
    const made = await transaction(pool, (db) => makePlan(db, booking)).catch((error) => { onError(error); return false; });
    if (made) plans++;
    else await pool.query('UPDATE bookings SET repair_at = now() + make_interval(secs => $2) WHERE id = $1', [booking.id, RETRY_SECONDS]);
  }
  return plans;
}

async function makePlan(db, { id, type_id: typeId, block_id: blockId }) {
  await takeTurn(db, blockId, typeId);
  const units = await usableUnits(db, blockId, typeId);
  const bookings = await lockAndRead(db, id, units);
  // It was cancelled, planned by another server, or the item came back while we waited for our turn.
  const target = bookings.find((b) => b.id === id);
  if (!target?.needsUnit || target.inPlan) return false;

  const moves = findPlan({ target: id, units, bookings });
  if (!moves) {
    await tellOnce(db, id);
    return false;
  }
  // The earlier the first start, the less time there is to answer.
  const start = Math.min(...moves.map((m) => bookings.find((b) => b.id === m.id).from.getTime()));
  const minutes = Math.min(MAX_ANSWER_MINUTES, Math.max(ANSWER_MINUTES, (start - Date.now()) / 60_000 / 6));
  const { rows: [plan] } = await db.query(
    `INSERT INTO plans (booking_id, block_id, type_id, answer_by) VALUES ($1, $2, $3, now() + make_interval(secs => $4)) RETURNING id`,
    [id, blockId, typeId, minutes * 60]);
  for (const move of moves)
    await db.query('INSERT INTO plan_moves (plan_id, booking_id, from_item_id, to_item_id) VALUES ($1, $2, $3, $4)', [plan.id, move.id, move.from, move.to]);
  await logEvent(db, { booking: id, plan: plan.id, what: 'plan_asked' });
  return true;
}

// Everything that takes up one of these units, plus the target booking. Locks the bookings first and reads
// them afterwards, so we never work with something that just changed.
async function lockAndRead(db, targetId, units) {
  const ids = units.map((u) => u.id);
  await db.query(`SELECT 1 FROM bookings WHERE status = 'held' AND (id = $1 OR item_id = ANY($2)) ORDER BY id FOR UPDATE`, [targetId, ids]);
  const { rows: bookings } = await db.query(
    `SELECT b.id, b.item_id AS unit, b.borrower_id AS borrower, b.model, b.area_id AS area, (SELECT gender FROM users WHERE id = b.borrower_id) AS gender, lower(b.during) AS "from", upper(b.during) AS "to",
            ${NEEDS_UNIT} AS "needsUnit", ${IN_PLAN} AS "inPlan",
            b.status = 'held' AND b.any_unit AND b.confirmed_at IS NOT NULL AND b.moves = 0 AND NOT ${IN_PLAN}
              AND lower(b.during) > now() + make_interval(mins => $3)
              AND NOT EXISTS (SELECT 1 FROM plan_moves m JOIN plans p ON p.id = m.plan_id -- we ask this favour only once
                WHERE m.booking_id = b.id AND p.booking_id <> b.id AND ${NO('borrower_yes')}) AS "canMove",
            ARRAY(SELECT owner_id FROM refusals WHERE booking_id = b.id
              UNION SELECT i.owner_id FROM plan_moves m JOIN plans p ON p.id = m.plan_id JOIN items i ON i.id = m.to_item_id
                WHERE m.booking_id = b.id AND (${NO('owner_yes')} OR ${NO('borrower_yes')})
              UNION ${NEVER_WITH('b.borrower_id')}) AS refused
     FROM bookings b
     WHERE (b.id = $1 AND b.status = 'held') OR (b.item_id = ANY($2) AND b.status IN ('held', 'out', 'late'))`,
    [targetId, ids, NOTICE_MINUTES]);
  const { rows: holds } = await db.query(
    `SELECT item_id AS unit, borrower_id AS borrower, lower(during) AS "from", upper(during) AS "to", false AS "canMove"
     FROM holds WHERE item_id = ANY($1)`, [ids]);
  return [...bookings, ...holds];
}

// We try again every minute, but the borrower hears only once that we found nothing yet.
const tellOnce = (db, bookingId) => db.query(
  `INSERT INTO events (booking_id, what) SELECT $1, 'still_looking' WHERE 'still_looking' IS DISTINCT FROM (
     SELECT what FROM events WHERE booking_id = $1 AND what IN ('still_looking', 'plan_asked', 'moved', 'refused') ORDER BY id DESC LIMIT 1)`, [bookingId]);

// ---------- Answering ----------

// Returns what the plan is now: 'asking', 'done', 'refused' or 'changed'.
export function answerPlan(pool, { planId, bookingId, userId, yes }) {
  return transaction(pool, async (db) => {
    const { rows: [found] } = await db.query('SELECT block_id, type_id FROM plans WHERE id = $1', [planId]);
    if (!found) fail('NOT_FOUND', 'This question does not exist.');
    await takeTurn(db, found.block_id, found.type_id); // always the turn first, then the plan, then the bookings, so nobody waits in a circle
    const { rows: [plan] } = await db.query('SELECT *, answer_by <= now() AS over FROM plans WHERE id = $1 FOR UPDATE', [planId]);
    const { rows: [move] } = await db.query(
      `SELECT b.borrower_id, i.owner_id FROM plan_moves m JOIN bookings b ON b.id = m.booking_id JOIN items i ON i.id = m.to_item_id
       WHERE m.plan_id = $1 AND m.booking_id = $2`, [planId, bookingId]);
    if (![move?.borrower_id, move?.owner_id].includes(userId)) fail('NOT_ASKED', 'You were not asked about this one.');
    if (plan.status !== 'asking' || plan.over) fail('TOO_LATE', 'This is already settled, so nothing changes for you.');

    const mine = userId === move.owner_id ? 'owner_yes' : 'borrower_yes'; // never both: nobody gets their own item
    await db.query(`UPDATE plan_moves SET ${mine} = $3 WHERE plan_id = $1 AND booking_id = $2`, [planId, bookingId, yes]);
    if (!yes) return { status: await endPlan(db, plan, 'refused', userId) };
    const { rows: moves } = await db.query('SELECT * FROM plan_moves WHERE plan_id = $1 ORDER BY booking_id', [planId]);
    if (!moves.every((m) => m.borrower_yes && m.owner_yes)) return { status: 'asking' };
    return { status: await saveMoves(db, plan, moves) ? 'done' : await endPlan(db, plan, 'changed') };
  });
}

// Saves all moves together. Returns false, with nothing moved, if the plan isn't possible any more.
async function saveMoves(db, plan, moves) {
  const units = await usableUnits(db, plan.block_id, plan.type_id);
  const bookings = await lockAndRead(db, plan.booking_id, units);
  const possible = moves.every((m) => {
    const booking = bookings.find((b) => b.id === m.booking_id), unit = units.find((u) => u.id === m.to_item_id);
    return booking && unit && booking.unit === m.from_item_id && booking.from > new Date() && fits(booking, unit)
      && (booking.id !== plan.booking_id || booking.needsUnit);
  });
  if (!possible) return false;

  await db.query('SAVEPOINT before_moves');
  try {
    await db.query('SET CONSTRAINTS no_double_booking DEFERRED');
    for (const m of moves) {
      await forgetChat(db, m.booking_id); // the new owner starts with an empty chat
      await db.query(
        `UPDATE bookings SET item_id = $2, moves = moves + 1, confirmed_at = now(), check_by = NULL, unsure = false,
           new_place = NULL, new_place_by = NULL WHERE id = $1`,
        [m.booking_id, m.to_item_id]);
    }
    await db.query('SET CONSTRAINTS no_double_booking IMMEDIATE'); // PostgreSQL checks the whole result here
  } catch (error) {
    // An owner just said yes to someone who needs the unit now. They have it, so this plan is over.
    if (error.code !== '23P01') throw error;
    await db.query('ROLLBACK TO SAVEPOINT before_moves');
    return false;
  }
  await db.query(`UPDATE plans SET status = 'done' WHERE id = $1`, [plan.id]);
  for (const m of moves)
    await logEvent(db, { booking: m.booking_id, what: 'moved', fromItem: m.from_item_id,
      note: m.booking_id === plan.booking_id ? 'The first one is not available' : 'Moved to make room for someone else' });
  return true;
}

// Nothing has moved. The units are free again, and the next pass looks for another plan.
async function endPlan(db, plan, status, actor = null) {
  await db.query('UPDATE plans SET status = $2 WHERE id = $1', [plan.id, status]);
  await db.query('UPDATE bookings SET repair_at = now() WHERE id = $1', [plan.booking_id]);
  await logEvent(db, { booking: plan.booking_id, plan: plan.id, actor, what: 'plan_ended', note: status });
  return status;
}

// Plans that ran out of time, that nobody needs any more, or where one of the bookings is gone.
export const PLANS_TO_CLOSE = `SELECT id FROM plans WHERE status = 'asking' AND (answer_by <= now()
  OR NOT EXISTS (SELECT 1 FROM bookings b WHERE b.id = plans.booking_id AND ${NEEDS_UNIT})
  OR EXISTS (SELECT 1 FROM plan_moves m JOIN bookings k ON k.id = m.booking_id
     WHERE m.plan_id = plans.id AND (k.status <> 'held' OR k.item_id <> m.from_item_id)))`;

export async function closePlan(db, planId) {
  const { rows: [plan] } = await db.query('SELECT *, answer_by <= now() AS over FROM plans WHERE id = $1', [planId]);
  await endPlan(db, plan, plan.over ? 'timeout' : 'changed');
}
