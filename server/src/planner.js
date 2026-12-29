// Which units a booking could use, and the best way to move bookings when a unit is late or its owner can't.
//
// "Unit" means one real item, such as Ravi's multimeter. If every other unit is taken, the search looks for
// a chain: Ravi moves from B to C, so that Asha can move from A to B. This file only finds the moves.
// Nothing happens until everyone agrees: see plans.js.
import { logEvent } from './db.js';
import { COLLECT_SECONDS, suits } from './rules.js';

export const MAX_MOVES = 3; // every move changes someone's pickup place, so we disturb as few people as we can

export const sameModel = (a, b) => a.toLowerCase() === b.toLowerCase();

// Can this booking use this unit? Whether the unit is free at that time is a separate question.
export const fits = (booking, unit) => unit.id !== booking.unit && unit.owner !== booking.borrower
  && !booking.refused?.includes(unit.owner)                          // this owner already said no, or one of them reported the other
  && (booking.model == null || sameModel(unit.model, booking.model)) // they can only use this model
  && (booking.area == null || unit.area === booking.area)            // they look only there
  && suits(unit.audience, unit.gender, booking.gender)               // some clothes are only for the same gender
  && !(unit.awayUntil > booking.from);                               // the owner isn't back yet

// The list of moves that gives the target booking a usable unit and needs a yes from the fewest people,
// or null if there is none.
//   units:    [{ id, owner, model, awayUntil, area }]                          only the units that can be used
//   bookings: [{ id, unit, borrower, model, area, from, to, canMove, refused }]  everything that takes up a unit
// Every move needs a yes from the borrower and from the new owner.
// It tries plans with one move first, then two, and so on, so the first one it finds asks the fewest people.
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

    for (const unit of units) {
      const { id } = unit;
      if (!fits(booking, unit)) continue;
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

const heldBy = (loan) => `EXISTS (SELECT 1 FROM bookings o WHERE o.item_id = b.item_id AND o.id <> b.id AND ${loan})`;

// True when booking "b" can't count on its unit, for the reasons above or because the last borrower still has it.
export const UNIT_LOST = `(${OWNER_OUT} OR ${heldBy(`o.status IN ('late', 'disputed')`)})`;

// True when booking "b" has started and there is no more reason to wait for its unit. An item that became late only a
// moment ago is probably on its way back, or its owner forgot to confirm. So it gets the normal pickup time first.
export const UNIT_GONE = `(lower(b.during) <= now() AND ${UNIT_LOST} AND (b.collect_by <= now() OR ${OWNER_OUT}
  OR ${heldBy(`(o.status = 'disputed' OR (o.status = 'late' AND upper(o.during) < lower(b.during) - interval '${COLLECT_SECONDS} seconds'))`)}))`;

// True when we should look for another unit. "unsure" means that the owner went quiet: the booking stays
// where it is, unless everyone agrees to something better.
export const NEEDS_UNIT = `(${UNIT_LOST} OR b.unsure)`;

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

// Units that can be booked ahead, but not always at every time: see "fits" and the view "taken". FOR SHARE keeps an owner from removing one while we give it to someone.
export const usableUnits = async (db, blockId, typeId) => (await db.query(
  `SELECT i.id, i.owner_id AS owner, i.model, u.away_until AS "awayUntil", u.area_id AS area, u.gender, t.audience FROM items i JOIN users u ON u.id = i.owner_id JOIN item_types t ON t.id = i.type_id
   WHERE u.block_id = $1 AND i.type_id = $2 AND i.active AND i.bookable AND NOT u.blocked AND NOT t.discreet AND NOT t.consumable
     AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.item_id = i.id AND (b.status IN ('late', 'disputed')
       OR (b.status = 'out' AND upper(b.during) < now())))
   ORDER BY i.id FOR SHARE OF i`, [blockId, typeId])).rows;
