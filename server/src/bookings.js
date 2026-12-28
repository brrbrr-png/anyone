// Booking ahead, picking up, returning, and everything that can go wrong in between.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { openAsk, reopenAsk } from './asks.js';
import { logEvent, transaction } from './db.js';
import { OWNER_OUT, refuse, takeTurn, usableUnits } from './planner.js';
import { checkCanBorrow, COLLECT_SECONDS, fail, MAX_UPCOMING, MAX_WRONG_CODES, START_REMIND_MINUTES } from './rules.js';

// Lock first, read second. If we did both at once and the planner switched the unit while we waited,
// PostgreSQL would still look for the old item and find nothing.
export async function lockBooking(db, bookingId) {
  await db.query('SELECT 1 FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
  const { rows: [booking] } = await db.query(
    `SELECT b.*, lower(b.during) AS starts, upper(b.during) AS ends, now() AS now, i.owner_id, i.type_id, t.consumable,
            ${OWNER_OUT} AS owner_out
     FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
     WHERE b.id = $1`, [bookingId]);
  return booking ?? fail('NOT_FOUND', 'This booking does not exist.');
}

export async function setStatus(db, booking, status, { actor = null, note = null } = {}) {
  await db.query('UPDATE bookings SET status = $2 WHERE id = $1', [booking.id, status]);
  await logEvent(db, { ask: booking.ask_id, booking: booking.id, actor, what: status, note });
}

// ---------- Booking ahead ----------

// Choose one exact item (itemId), or a type (typeId) to get any free unit. With a type, the planner can
// switch the unit later if it is late.
export async function bookAhead(pool, userId, { itemId, typeId, from, to }) {
  const start = new Date(from), end = new Date(to);
  const minutes = (end - start) / 60_000;
  if (!(minutes >= 5 && minutes <= 720)) fail('BAD_TIME', 'Choose between 5 minutes and 12 hours.');
  if (start < Date.now() - 60_000 || start > Date.now() + 14 * 86_400_000) fail('BAD_TIME', 'Choose a time in the next 14 days.');

  let units = [itemId];
  try {
    const booked = await transaction(pool, async (db) => {
      const user = await checkCanBorrow(db, userId);
      const { rows: [{ upcoming }] } = await db.query(
        `SELECT count(*)::int AS upcoming FROM bookings WHERE borrower_id = $1 AND status = 'held'`, [userId]);
      if (upcoming >= MAX_UPCOMING) fail('TOO_MANY', `You can have ${MAX_UPCOMING} bookings waiting at a time.`);

      if (typeId) {
        await takeTurn(db, user.block_id, typeId);
        units = (await usableUnits(db, user.block_id, typeId)).filter((u) => u.owner !== userId).map((u) => u.id);
        if (!units.length) fail('NOT_BOOKABLE', 'Nobody has one of these to book right now.');
        itemId = await freeUnit(db, units, start, end);
        if (!itemId) return null; // answered below, after this connection is given back
      }
      const { rows: [item] } = await db.query(
        `SELECT i.*, bl.speedup, EXISTS (
           SELECT 1 FROM bookings b WHERE b.item_id = i.id AND (b.status IN ('late', 'disputed')
             OR (b.status = 'out' AND upper(b.during) < now()))) AS not_back
         FROM items i JOIN item_types t ON t.id = i.type_id JOIN users o ON o.id = i.owner_id JOIN blocks bl ON bl.id = o.block_id
         WHERE i.id = $1 AND i.active AND i.bookable AND NOT t.discreet AND NOT t.consumable
           AND o.block_id = $2 AND NOT o.blocked FOR SHARE OF i`, [itemId, user.block_id]);
      if (!item) fail('NOT_BOOKABLE', 'This item cannot be booked ahead.');
      if (item.owner_id === userId) fail('YOUR_OWN', 'This one is already yours.');
      if (item.not_back) fail('NOT_BACK', 'This item has not come back yet, so it cannot be booked.');

      if (!typeId) await takeTurn(db, user.block_id, item.type_id);
      const { rows: [booking] } = await db.query(
        `INSERT INTO bookings (item_id, borrower_id, during, collect_by, any_unit, start_reminded)
         VALUES ($1, $2, tstzrange($3, $4), $3::timestamptz + make_interval(secs => $5), $6, $3 <= now() + make_interval(mins => $7)) RETURNING id`,
        [itemId, userId, start, end, COLLECT_SECONDS / item.speedup, Boolean(typeId), START_REMIND_MINUTES]);
      await logEvent(db, { booking: booking.id, actor: userId, what: 'booked' });
      return { bookingId: booking.id };
    });
    return booked ?? await alreadyBooked(pool, units, start, minutes);
  } catch (error) {
    // The database refused an overlapping booking, so offer the next free time instead.
    if (error.code === '23P01') await alreadyBooked(pool, units, start, minutes);
    throw error;
  }
}

// Club items first, then whoever has the fewest bookings waiting, so the same owner isn't always chosen.
async function freeUnit(db, units, start, end) {
  const { rows: [unit] } = await db.query(
    `SELECT i.id FROM items i WHERE i.id = ANY($1) AND NOT EXISTS (
       SELECT 1 FROM bookings WHERE item_id = i.id AND status IN ('held', 'out', 'late') AND during && tstzrange($2, $3))
     ORDER BY i.club IS NULL, (SELECT count(*) FROM bookings WHERE item_id = i.id AND status = 'held'), i.id LIMIT 1`, [units, start, end]);
  return unit?.id;
}

async function alreadyBooked(pool, units, start, minutes) {
  const times = await Promise.all(units.map((id) => nextFree(pool, id, start, minutes)));
  fail('ALREADY_BOOKED', 'Someone has it at that time.', { nextFree: new Date(Math.min(...times)) });
}

// The first gap of this length, starting from the time they wanted.
export async function nextFree(pool, itemId, from, minutes) {
  const { rows } = await pool.query(
    `SELECT lower(during) AS starts, upper(during) AS ends FROM bookings
     WHERE item_id = $1 AND status IN ('held', 'out', 'late') AND upper(during) > $2 ORDER BY lower(during)`, [itemId, from]);
  let start = from.getTime();
  for (const booking of rows) {
    if (booking.starts.getTime() - start >= minutes * 60_000) break;
    start = Math.max(start, booking.ends.getTime());
  }
  return new Date(start);
}

// ---------- Changing plans before pickup ----------

export function cancelBooking(pool, { bookingId, userId }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    if (booking.borrower_id !== userId) fail('NOT_YOURS', 'This is not your booking.');
    if (booking.status !== 'held') fail('TOO_LATE', 'You can only cancel before pickup.');
    await setStatus(db, booking, 'cancelled', { actor: userId });
  });
}

// The owner can't do it after all, or the borrower says they aren't answering.
// Either way the borrower did nothing wrong, so the app looks for someone else.
// If they booked a type, they keep the booking while the planner looks for another unit.
export function helperFellThrough(pool, { bookingId, userId }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    const isOwner = booking.owner_id === userId;
    if (!isOwner && booking.borrower_id !== userId) fail('NOT_YOURS', 'This is not your booking.');
    if (booking.status !== 'held') fail('TOO_LATE', 'The item has already been picked up or released.');
    if (!isOwner && booking.now < booking.starts) fail('TOO_EARLY', 'Your booking has not started yet.');
    const why = { actor: userId, note: isOwner ? 'The owner backed out' : 'The owner did not answer' };
    const isNew = booking.ask_id || await refuse(db, booking, why);
    if (isNew && !booking.any_unit) await release(db, booking, why);
  });
}

export async function release(db, booking, why) {
  await setStatus(db, booking, 'released', why);
  if (booking.ask_id) await reopenAsk(db, booking.ask_id, booking.owner_id);
  else await findAnother(db, booking);
}

// A booked item isn't available any more. If it was needed now, ask around for another one.
async function findAnother(db, booking) {
  const minutes = Math.floor((booking.ends - booking.now) / 60_000);
  if (booking.starts <= booking.now && minutes >= 5)
    await openAsk(db, booking.borrower_id, { typeId: booking.type_id, minutes, replaces: booking.id });
}

// ---------- Pickup and return ----------

// The 4-digit code is worked out from a secret, so it is never stored in the database.
export function codeFor(secret, bookingId) {
  if (!secret) throw new Error('HANDOVER_SECRET is not set');
  const hash = createHmac('sha256', secret).update(`pickup:${bookingId}`).digest();
  return String(hash.readUInt32BE(0) % 10_000).padStart(4, '0');
}

// Only the borrower sees the code. They show it once the item is in their hands.
export async function pickupCode(pool, secret, { bookingId, userId }) {
  const { rowCount } = await pool.query(
    `SELECT 1 FROM bookings WHERE id = $1 AND borrower_id = $2 AND status = 'held' AND lower(during) <= now()`, [bookingId, userId]);
  if (!rowCount) fail('NO_CODE', 'Your code appears when it is time to pick up the item.');
  return codeFor(secret, bookingId);
}

// The owner types the borrower's code. A wrong code is returned rather than thrown,
// because throwing would undo the attempt counter.
export async function handOver(pool, secret, { bookingId, userId, code }) {
  try {
    return await transaction(pool, async (db) => {
      const booking = await lockBooking(db, bookingId);
      if (booking.owner_id !== userId) fail('NOT_YOURS', 'Only the owner can hand this over.');
      if (booking.status !== 'held' || booking.owner_out || booking.now < booking.starts || booking.now > booking.collect_by)
        fail('CANNOT_HAND_OVER', 'This item is not waiting to be picked up.');

      const typed = Buffer.from(String(code)), expected = Buffer.from(codeFor(secret, bookingId));
      if (typed.length === expected.length && timingSafeEqual(typed, expected)) {
        await setStatus(db, booking, booking.consumable ? 'returned' : 'out',
          { actor: userId, note: booking.consumable ? 'Given away, nothing to return' : null });
        return { handedOver: true };
      }
      const wrong = booking.wrong_codes + 1;
      await db.query('UPDATE bookings SET wrong_codes = $2 WHERE id = $1', [bookingId, wrong]);
      if (wrong >= MAX_WRONG_CODES) await release(db, booking, { actor: userId, note: 'Too many wrong codes' });
      return { handedOver: false, attemptsLeft: MAX_WRONG_CODES - wrong };
    });
  } catch (error) {
    if (error.code === '23505') fail('STILL_OUT', 'The last borrower has not returned this item yet.');
    throw error;
  }
}

export function gotItBack(pool, { bookingId, userId }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    if (booking.owner_id !== userId) fail('NOT_YOURS', 'Only the owner can confirm the return.');
    if (!['out', 'late'].includes(booking.status)) fail('NOT_OUT', 'This item is not out right now.');
    await setStatus(db, booking, 'returned', { actor: userId, note: booking.status === 'late' ? 'Returned late' : null });
  });
}

// ---------- Problems ----------

export function reportProblem(pool, { bookingId, userId, note }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    if (![booking.owner_id, booking.borrower_id].includes(userId)) fail('NOT_YOURS', 'This is not your booking.');
    if (!['out', 'late'].includes(booking.status)) fail('NOT_OUT', 'You can report a problem while the item is out.');
    await setStatus(db, booking, 'disputed', { actor: userId, note });
  });
}

// An admin can also settle a loan that nobody reported, for example when the owner forgets to confirm.
export function settleBooking(pool, { bookingId, adminId, outcome, note }) {
  if (!['returned', 'lost'].includes(outcome)) fail('BAD_OUTCOME', 'Choose returned or lost.');
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    const { rowCount: isAdmin } = await db.query(
      `SELECT 1 FROM users a JOIN users o ON o.block_id = a.block_id WHERE a.id = $1 AND a.role = 'admin' AND o.id = $2`,
      [adminId, booking.owner_id]);
    if (!isAdmin) fail('ADMIN_ONLY', "Only this block's admin can settle this.");
    if (!['out', 'late', 'disputed'].includes(booking.status)) fail('NOT_OUT', 'This item is not out right now.');
    await setStatus(db, booking, outcome, { actor: adminId, note });
    if (outcome === 'lost') await db.query('UPDATE items SET active = false WHERE id = $1', [booking.item_id]);
  });
}

// ---------- Called by the worker when time runs out ----------

export async function markLate(db, bookingId) {
  const booking = await lockBooking(db, bookingId);
  await setStatus(db, booking, 'late');
  const { rows: next } = await db.query(
    `SELECT id FROM bookings WHERE item_id = $1 AND status = 'held' ORDER BY lower(during) LIMIT 1`, [booking.item_id]);
  if (next.length) await logEvent(db, { booking: next[0].id, what: 'at_risk', note: 'The item is late coming back' });
}

// Their booking has started, but the item isn't there and the planner found no other unit.
export async function rescue(db, bookingId) {
  await release(db, await lockBooking(db, bookingId), { note: 'No other one was free in time' });
}

// Nobody recorded a pickup. The app can't tell whose fault that was, so it frees the item and blames nobody.
export async function releaseMissed(db, bookingId) {
  await setStatus(db, await lockBooking(db, bookingId), 'released', { note: 'Nobody recorded the pickup' });
}

export async function remind(db, bookingId) {
  const booking = await lockBooking(db, bookingId);
  await db.query('UPDATE bookings SET reminded = true WHERE id = $1', [bookingId]);
  await logEvent(db, { booking: booking.id, what: 'due_soon' });
}

export async function remindStart(db, bookingId) {
  await db.query('UPDATE bookings SET start_reminded = true WHERE id = $1', [bookingId]);
  await logEvent(db, { booking: bookingId, what: 'starts_soon' });
}
