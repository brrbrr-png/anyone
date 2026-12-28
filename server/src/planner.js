// When a unit is late or lost, or its owner says no, finds other units for the bookings that were waiting for it.
//
// "Unit" means one real item, such as Ravi's multimeter. Someone who books a type ("any multimeter")
// can be switched to another unit. If every other unit is taken, the planner looks for a chain:
// Ravi moves from B to C, so that Asha can move from A to B. All moves are saved together or not at all.
import { logEvent, transaction } from './db.js';
import { COLLECT_SECONDS } from './rules.js';

const HOURS_AHEAD = 6;       // if an item is late, later bookings can wait, because it may still come back
const NOTICE_MINUTES = 30;   // nobody else is moved this close to their start time
const RETRY_SECONDS = 60;    // how long to wait after finding no plan
export const MAX_MOVES = 3; // every move changes someone's pickup place, so we disturb as few people as we can

// The shortest list of moves that gives the target booking a usable unit, or null if there is none.
//   units:    [{ id, owner }]                                       only the units that can be used
//   bookings: [{ id, unit, borrower, from, to, canMove, refused }]  everything that takes up a unit
//             refused: the owners who already said no to this booking
// It tries plans with one move first, then two, then three, so the first one it finds is the shortest.
export function findPlan({ target, units, bookings, maxMoves = MAX_MOVES }) {
  const onUnit = new Map(units.map((u) => [u.id, []]));
  for (const b of bookings) onUnit.get(b.unit)?.push(b);
  const overlap = (a, b) => a.from < b.to && b.from < a.to;

  // homeless: bookings that need a unit. placed: where we have already put someone.
  function place(homeless, placed, movesLeft) {
    if (!homeless.length) return placed;
    if (homeless.length > movesLeft) return null;
    const [booking, ...others] = homeless;
    const settled = (b) => placed.some((p) => p.booking === b) || homeless.includes(b);

    for (const { id, owner } of units) {
      if (id === booking.unit || owner === booking.borrower || booking.refused?.includes(owner)) continue;
      if (placed.some((p) => p.to === id && overlap(p.booking, booking))) continue;
      const inTheWay = onUnit.get(id).filter((b) => overlap(b, booking) && !settled(b));
      if (!inTheWay.every((b) => b.canMove)) continue;
      const plan = place([...others, ...inTheWay], [...placed, { booking, to: id }], movesLeft - 1);
      if (plan) return plan;
    }
    return null;
  }

  const first = bookings.find((b) => b.id === target);
  for (let moves = 1; moves <= maxMoves; moves++) {
    const plan = place([first], [], moves);
    if (plan) return plan.map(({ booking, to }) => ({ id: booking.id, from: booking.unit, to }));
  }
  return null;
}

// ---------- The units of one type in one block ----------

// True when the owner of booking "b" won't hand it over: they said no, they are blocked, or the item is gone.
export const OWNER_OUT = `EXISTS (SELECT 1 FROM items oi JOIN users ou ON ou.id = oi.owner_id WHERE oi.id = b.item_id
  AND (NOT oi.active OR ou.blocked OR EXISTS (SELECT 1 FROM refusals WHERE booking_id = b.id AND owner_id = ou.id)))`;

// True when booking "b" can't count on its unit, for the reasons above or because the last borrower still has it.
export const UNIT_LOST = `(${OWNER_OUT} OR EXISTS (
  SELECT 1 FROM bookings o WHERE o.item_id = b.item_id AND o.id <> b.id AND o.status IN ('late', 'disputed')))`;

// Remembers that this owner is out for this booking. The next worker pass looks for another unit.
// Returns false if we already knew.
export async function refuse(db, booking, { actor, note }) {
  const { rowCount } = await db.query('INSERT INTO refusals VALUES ($1, $2) ON CONFLICT DO NOTHING', [booking.id, booking.owner_id]);
  if (!rowCount) return false;
  await db.query('UPDATE bookings SET repair_at = now() WHERE id = $1', [booking.id]);
  await logEvent(db, { booking: booking.id, actor, what: 'refused', note });
  return true;
}

// Bookings ahead and the planner take turns for each type in a block. Take this before locking any booking,
// and never lock an ask after it, because asks are locked before bookings everywhere else.
export const takeTurn = (db, blockId, typeId) => db.query('SELECT pg_advisory_xact_lock($1, $2)', [blockId, typeId]);

// Units that can be booked ahead. FOR SHARE keeps an owner from removing one while we give it to someone.
export const usableUnits = async (db, blockId, typeId) => (await db.query(
  `SELECT i.id, i.owner_id AS owner FROM items i JOIN users u ON u.id = i.owner_id JOIN item_types t ON t.id = i.type_id
   WHERE u.block_id = $1 AND i.type_id = $2 AND i.active AND i.bookable AND NOT u.blocked AND NOT t.discreet AND NOT t.consumable
     AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.item_id = i.id AND (b.status IN ('late', 'disputed')
       OR (b.status = 'out' AND upper(b.during) < now())))
   ORDER BY i.id FOR SHARE OF i`, [blockId, typeId])).rows;

// ---------- Repairing ----------

// Finds every booking that lost its unit and tries to save it. Returns how many bookings were moved.
// There is no separate to-do list: what needs repair is worked out from the bookings, so a restart loses nothing.
export async function repairDue(pool, onError = console.error) {
  const { rows } = await pool.query(
    `SELECT b.id, i.type_id, u.block_id FROM bookings b JOIN items i ON i.id = b.item_id JOIN users u ON u.id = i.owner_id
     WHERE b.status = 'held' AND b.any_unit AND (lower(b.during) <= now() + make_interval(hours => $1) OR ${OWNER_OUT})
       AND (b.repair_at <= now() OR lower(b.during) <= now()) AND ${UNIT_LOST}
     ORDER BY lower(b.during), b.id`, [HOURS_AHEAD]);
  let moved = 0;
  for (const lost of rows) {
    // One booking that goes wrong must not hold up the others.
    const moves = await repair(pool, lost).catch((error) => { onError(error); return 0; });
    if (!moves) await pool.query('UPDATE bookings SET repair_at = now() + make_interval(secs => $2) WHERE id = $1', [lost.id, RETRY_SECONDS]);
    moved += moves;
  }
  return moved;
}

async function repair(pool, lost) {
  for (let tries = 1; ; tries++) {
    try {
      return await transaction(pool, (db) => planAndSave(db, lost));
    } catch (error) {
      // Someone who was asked just promised a unit we wanted. Nothing was saved, so look again.
      if (error.code !== '23P01') throw error;
      if (tries === 3) return 0;
    }
  }
}

async function planAndSave(db, { id, type_id: typeId, block_id: blockId }) {
  await takeTurn(db, blockId, typeId);
  const units = await usableUnits(db, blockId, typeId);
  // Lock the bookings first and read them afterwards, so we never plan with something that just changed.
  await db.query(
    `SELECT 1 FROM bookings WHERE status = 'held' AND (id = $1 OR item_id = ANY($2)) ORDER BY id FOR UPDATE`, [id, units.map((u) => u.id)]);
  const { rows: bookings } = await db.query(
    `SELECT b.id, b.item_id AS unit, b.borrower_id AS borrower, lower(b.during) AS "from", upper(b.during) AS "to",
            b.status = 'held' AND b.any_unit AND b.moves = 0 AND lower(b.during) > now() + make_interval(mins => $3) AS "canMove",
            ARRAY(SELECT owner_id FROM refusals WHERE booking_id = b.id) AS refused,
            b.id = $1 AND ${UNIT_LOST} AS lost, lower(b.during) <= now() AS started
     FROM bookings b
     WHERE (b.id = $1 AND b.status = 'held') OR (b.item_id = ANY($2) AND b.status IN ('held', 'out', 'late'))`,
    [id, units.map((u) => u.id), NOTICE_MINUTES]);
  // It was cancelled, repaired by another server, or the item came back while we waited for our turn.
  const target = bookings.find((b) => b.lost);
  if (!target) return 0;

  const plan = findPlan({ target: id, units, bookings });
  if (!plan) {
    if (!target.started) await tellOnce(db, id); // after the start, the rescue that follows tells them
    return 0;
  }
  await db.query('SET CONSTRAINTS no_double_booking DEFERRED');
  for (const move of plan) {
    // If the start has passed, the new owner gets the full pickup time too.
    await db.query(
      `UPDATE bookings SET item_id = $2, moves = moves + 1, collect_by = CASE WHEN lower(during) > now() THEN collect_by
         ELSE now() + make_interval(secs => $3 / (SELECT speedup FROM blocks WHERE id = $4)) END WHERE id = $1`,
      [move.id, move.to, COLLECT_SECONDS, blockId]);
    await logEvent(db, { booking: move.id, what: 'moved', fromItem: move.from,
      note: move.id === id ? 'The first one is not available' : 'Moved to make room for someone else' });
  }
  await db.query('SET CONSTRAINTS no_double_booking IMMEDIATE'); // PostgreSQL checks the whole result here
  return plan.length;
}

// We try again every minute, but the borrower hears only once that we found nothing yet.
const tellOnce = (db, bookingId) => db.query(
  `INSERT INTO events (booking_id, what) SELECT $1, 'still_looking' WHERE 'still_looking' IS DISTINCT FROM (
     SELECT what FROM events WHERE booking_id = $1 AND what IN ('still_looking', 'moved', 'refused') ORDER BY id DESC LIMIT 1)`, [bookingId]);
