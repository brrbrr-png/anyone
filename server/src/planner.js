// When a unit is late or lost, finds other units for the bookings that were waiting for it.
//
// "Unit" means one real item, such as Ravi's multimeter. Someone who books a type ("any multimeter")
// can be switched to another unit. If every other unit is taken, the planner looks for a chain:
// Ravi moves from B to C, so that Asha can move from A to B. All moves are saved together or not at all.
export const MAX_MOVES = 3; // every move changes someone's pickup place, so we disturb as few people as we can

// The shortest list of moves that gives the target booking a usable unit, or null if there is none.
//   units:    [{ id, owner }]                                    only the units that can be used
//   bookings: [{ id, unit, borrower, from, to, canMove }]        everything that takes up a unit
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
      if (id === booking.unit || owner === booking.borrower) continue;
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
