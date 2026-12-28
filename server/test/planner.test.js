import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPlan } from '../src/planner.js';

// Units A, B, C... belong to owners 101, 102, 103... Hours keep the examples easy to read.
const unit = (id) => ({ id, owner: 100 + id });
const booking = (id, unitId, from, to, more = {}) => ({ id, unit: unitId, borrower: id, from, to, canMove: true, ...more });
const [A, B, C, D] = [1, 2, 3, 4];

test('a free unit needs one move', () => {
  const plan = findPlan({ target: 1, units: [unit(B)], bookings: [booking(1, A, 14, 16)] });
  assert.deepEqual(plan, [{ id: 1, from: A, to: B }]);
});

test('one clash: the other booking moves on, and both are kept', () => {
  const plan = findPlan({ target: 1, units: [unit(B), unit(C)], bookings: [
    booking(1, A, 14, 16), booking(2, B, 15, 17), booking(3, C, 12, 15)] });
  assert.deepEqual(plan, [{ id: 1, from: A, to: B }, { id: 2, from: B, to: C }]);
});

test('three moves are the most it will make', () => {
  // 1 owns C, and D is busy until 15. So the only way is 1 to B, 2 to C, 3 to D.
  const units = [unit(B), { id: C, owner: 1 }, unit(D)];
  const bookings = [booking(1, A, 14, 18), booking(2, B, 14, 17), booking(3, C, 16, 17), booking(4, D, 14, 15, { canMove: false })];
  assert.deepEqual(findPlan({ target: 1, units, bookings }), [{ id: 1, from: A, to: B }, { id: 2, from: B, to: C }, { id: 3, from: C, to: D }]);
  assert.equal(findPlan({ target: 1, units, bookings, maxMoves: 2 }), null);
});

test('it asks as few people as it can: two club items before one personal item with a longer chain', () => {
  const club = (id) => ({ ...unit(id), club: 'Robotics Club' });
  assert.deepEqual(findPlan({ target: 1, units: [unit(B), club(C)], bookings: [booking(1, A, 14, 16)] }), [{ id: 1, from: A, to: C }]);
  // B to D with two personal owners needs 4 yeses. The three club units need 3.
  const units = [unit(B), unit(C), club(D), club(5), club(6)];
  const bookings = [booking(1, A, 14, 18), booking(2, B, 14, 17), booking(3, D, 14, 16), booking(4, 5, 16, 17), booking(5, 6, 17, 18, { canMove: false }), booking(6, C, 17, 18, { canMove: false })];
  const plan = findPlan({ target: 1, units, bookings });
  assert.ok(plan.every((m) => m.to > C), JSON.stringify(plan));
});

test('the wrong model and an owner who is away are never offered', () => {
  const units = [{ ...unit(B), model: 'fx-82MS' }, { ...unit(C), model: 'FX-991EX' }, { ...unit(D), model: 'fx-991EX', awayUntil: 15 }];
  const plan = (more) => findPlan({ target: 1, units, bookings: [booking(1, A, 14, 16, more)] })?.[0].to;
  assert.equal(plan({ model: 'fx-991EX' }), C);
  assert.equal(plan({ model: null }), B);
  assert.equal(plan({ model: 'fx-991EX', refused: [100 + C] }), undefined);
});

test('someone who has the item, or starts soon, is never moved', () => {
  assert.equal(findPlan({ target: 1, units: [unit(B), unit(C)], bookings: [
    booking(1, A, 14, 16), booking(2, B, 14, 16, { canMove: false }), booking(3, C, 14, 16, { canMove: false })] }), null);
});

test('nobody is given their own unit', () => {
  assert.equal(findPlan({ target: 1, units: [{ id: B, owner: 1 }], bookings: [booking(1, A, 14, 16)] }), null);
});

// Tries every way to put the movable bookings on the units, with no cleverness, and counts the fewest moves.
function fewestMovesTheSlowWay({ target, units, bookings }) {
  let best = Infinity;
  (function assign(i, at) {
    if (i === bookings.length) {
      for (const [n, a] of bookings.entries()) for (let m = n + 1; m < bookings.length; m++)
        if (at[n] === at[m] && Math.max(a.from, bookings[m].from) < Math.min(a.to, bookings[m].to)) return;
      best = Math.min(best, bookings.filter((b, n) => at[n] !== b.unit).length);
      return;
    }
    const b = bookings[i];
    if (b.id !== target) assign(i + 1, [...at, b.unit]);
    if (b.canMove) for (const u of units) if (u.id !== b.unit && u.owner !== b.borrower && !b.refused?.includes(u.owner)) assign(i + 1, [...at, u.id]);
  })(0, []);
  return best <= 3 ? best : null;
}

test('500 random cases: agrees with trying every possible plan', () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const seen = {};
  for (let round = 0; round < 500; round++) {
    const units = [B, C, D, 5].slice(0, 2 + random(3)).map((id) => ({ id, owner: 1 + random(12) }));
    // Sometimes the unit itself is fine for others, and only its owner said no to booking 1.
    if (random(2)) units.push({ id: A, owner: 50 });
    const bookings = [booking(1, A, 10, 12 + random(3), { refused: [50, 1 + random(12)] })];
    for (let id = 2; id <= 9; id++) {
      const from = 8 + random(6);
      const next = booking(id, units[random(units.length)].id, from, from + 1 + random(3), { canMove: random(6) > 0, refused: random(3) ? [] : [1 + random(12)] });
      if (!bookings.some((b) => b.unit === next.unit && b.from < next.to && next.from < b.to)) bookings.push(next);
    }
    const input = { target: 1, units, bookings };
    const plan = findPlan(input), expected = fewestMovesTheSlowWay(input);
    assert.equal(plan?.length ?? null, expected, JSON.stringify(input));
    seen[expected] = (seen[expected] ?? 0) + 1;

    if (!plan) continue;
    const after = bookings.map((b) => ({ ...b, unit: plan.find((m) => m.id === b.id)?.to ?? b.unit }));
    for (const a of after) for (const b of after)
      assert.ok(a.id >= b.id || a.unit !== b.unit || a.to <= b.from || b.to <= a.from, 'the plan itself has a clash');
  }
  for (const kind of [1, 2, 3, null]) assert.ok(seen[kind] >= 5, `only ${seen[kind]} cases with ${kind} moves`);
});
