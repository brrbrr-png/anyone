// Booking ahead, picking up, returning, and everything that can go wrong in between.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { openAsk, reopenAsk } from './asks.js';
import { CHAT_START, forgetChat, MESSAGES } from './chat.js';
import { logEvent, transaction } from './db.js';
import { OWNER_OUT, refuse, sameModel, takeTurn, usableUnits } from './planner.js';
import { ANSWER_HOURS, ANSWER_MINUTES, checkCanBorrow, checkNotOwnCase, COLLECT_SECONDS, fail, HANDOVER_SECONDS, LATE_MINUTES, MAX_MESSAGES, MAX_PLACES, MAX_UPCOMING, MAX_WRONG_CODES, MESSAGES_A_MINUTE, NEVER_WITH, START_REMIND_MINUTES, SUITS, suits } from './rules.js';

// Lock first, read second. If we did both at once and the planner switched the unit while we waited,
// PostgreSQL would still look for the old item and find nothing.
export async function lockBooking(db, bookingId) {
  await db.query('SELECT 1 FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
  const { rows: [booking] } = await db.query(
    `SELECT b.*, lower(b.during) AS starts, upper(b.during) AS ends, now() AS now, i.owner_id, i.type_id, i.giveaway, t.consumable OR i.giveaway AS keep,
            ${OWNER_OUT} AS owner_out
     FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
     WHERE b.id = $1`, [bookingId]);
  return booking ?? fail('NOT_FOUND', 'This booking does not exist.');
}

export async function setStatus(db, booking, status, { actor = null, note = null } = {}) {
  await db.query('UPDATE bookings SET status = $2 WHERE id = $1', [booking.id, status]);
  await logEvent(db, { ask: booking.ask_id, booking: booking.id, actor, what: status, note });
  if (['returned', 'released', 'cancelled', 'lost'].includes(status)) await forgetChat(db, booking.id);
}

// ---------- Booking ahead ----------

// Choose one exact item (itemId), or a type (typeId) to get any free unit, if needed of one model only.
// With a type, the planner can suggest another unit later. The booking is a request until the owner says yes.
export async function bookAhead(pool, userId, { itemId, typeId, model = null, note = '', place = '', area = null, from, to }) {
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
        const never = (await db.query(NEVER_WITH('$1::int'), [userId])).rows.map((r) => r.id);
        units = (await usableUnits(db, user.block_id, typeId))
          .filter((u) => u.owner !== userId && !never.includes(u.owner) && (!area || u.area === area) && (model == null || sameModel(u.model, model)) && suits(u.audience, u.gender, user.gender)).map((u) => u.id);
        if (!units.length) fail('NOT_BOOKABLE', `Nobody ${area ? 'there ' : ''}has ${model == null ? 'one of these' : 'this model'} to book right now.${area ? ' You can look in the full campus.' : ''}`);
        itemId = await freeUnit(db, units, start, end);
        if (!itemId) return null; // answered below, after this connection is given back
      }
      const { rows: [item] } = await db.query(
        `SELECT i.*, bl.speedup, EXISTS (
           SELECT 1 FROM bookings b WHERE b.item_id = i.id AND (b.status IN ('late', 'disputed')
             OR (b.status = 'out' AND upper(b.during) < now()))) AS not_back
         FROM items i JOIN item_types t ON t.id = i.type_id JOIN users o ON o.id = i.owner_id JOIN blocks bl ON bl.id = o.block_id
         WHERE i.id = $1 AND i.active AND i.bookable AND NOT t.discreet AND NOT t.consumable
           AND o.block_id = $2 AND NOT o.blocked AND o.id NOT IN (${NEVER_WITH('$3::int')}) AND ${SUITS('t.audience', 'o.gender', '$4::text')} FOR SHARE OF i`, [itemId, user.block_id, userId, user.gender]);
      if (!item) fail('NOT_BOOKABLE', 'This item cannot be booked ahead.');
      if (item.owner_id === userId) fail('YOUR_OWN', 'This one is already yours.');
      if (item.not_back) fail('NOT_BACK', 'This item has not come back yet, so it cannot be booked.');

      if (!typeId) {
        await takeTurn(db, user.block_id, item.type_id);
        if (!await freeUnit(db, units, start, end)) return null;
      }
      const { rows: [booking] } = await db.query(
        `INSERT INTO bookings (item_id, borrower_id, during, collect_by, any_unit, model, start_reminded, note, place, area_id, confirmed_at, answer_by)
         VALUES ($1, $2, tstzrange($3, $4), $3::timestamptz + make_interval(secs => $5), $6, $7, $3 <= now() + make_interval(mins => $8), $11, $12, $13,
           NULL, -- the owner is always asked first
           least(now() + make_interval(secs => $9), -- they have until shortly before the start
             greatest(now() + make_interval(secs => $10), $3::timestamptz - make_interval(mins => $8)))) RETURNING id`,
        [itemId, userId, start, end, COLLECT_SECONDS / item.speedup, Boolean(typeId), typeId ? model : null, START_REMIND_MINUTES,
          ANSWER_HOURS * 3600 / item.speedup, ANSWER_MINUTES * 60 / item.speedup, note, place, typeId ? area : null]);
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
       SELECT 1 FROM taken WHERE item_id = i.id AND during && tstzrange($2, $3))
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
    `SELECT lower(during) AS starts, upper(during) AS ends FROM taken
     WHERE item_id = $1 AND upper(during) > $2 ORDER BY lower(during)`, [itemId, from]);
  let start = from.getTime();
  for (const booking of rows) {
    if (booking.starts.getTime() - start >= minutes * 60_000) break;
    start = Math.max(start, booking.ends.getTime());
  }
  return new Date(start);
}

// The owner says yes, to a new request or to "is this still OK?". They can suggest another meeting place.
export function confirmBooking(pool, { bookingId, userId, place = null }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    if (booking.owner_id !== userId) fail('NOT_YOURS', 'Only the owner can answer this.');
    if (booking.status !== 'held' || booking.owner_out) fail('TOO_LATE', 'This request is already closed.');
    // If they answer after the start, the borrower still gets the full time to pick it up.
    await db.query(
      `UPDATE bookings SET confirmed_at = now(), check_by = NULL, unsure = false,
         collect_by = greatest(collect_by, now() + make_interval(secs => $2 / (SELECT bl.speedup FROM users u JOIN blocks bl ON bl.id = u.block_id WHERE u.id = $3))),
         start_reminded = start_reminded OR lower(during) <= now() + make_interval(mins => $4),
         place = COALESCE($5, place) WHERE id = $1`, [bookingId, COLLECT_SECONDS, userId, START_REMIND_MINUTES, place]);
    await logEvent(db, { booking: bookingId, actor: userId, what: 'confirmed' });
  });
}

// ---------- Changing plans before pickup ----------

// The owner says that the borrower has the item, so the borrower can't walk away from the question.
const answerFirst = (booking) => booking.owner_gave && fail('ANSWER_FIRST', 'The owner says that you have the item. Please answer that first.');

export function cancelBooking(pool, { bookingId, userId }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    if (booking.borrower_id !== userId) fail('NOT_YOURS', 'This is not your booking.');
    if (booking.status !== 'held') fail('TOO_LATE', 'You can only cancel before pickup.');
    answerFirst(booking);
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
    if (!isOwner) answerFirst(booking);
    if (!isOwner && booking.now < booking.starts) fail('TOO_EARLY', 'Your booking has not started yet.');
    await ownerIsOut(db, booking, { actor: userId, note: isOwner ? 'The owner backed out' : 'The owner did not answer' });
  });
}

async function ownerIsOut(db, booking, why) {
  const isNew = booking.ask_id || await refuse(db, booking, why);
  if (isNew && !booking.any_unit) await release(db, booking, why);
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
    await openAsk(db, booking.borrower_id, { typeId: booking.type_id, minutes,
      model: booking.model, note: booking.note, place: booking.place, area: booking.area_id, replaces: booking.id });
}

// ---------- Finding each other ----------

const extraTime = (db, booking) => db.query( // the pickup waits longer, so nobody loses the item on the way
  `UPDATE bookings SET collect_by = greatest(collect_by, now()) + make_interval(secs => $2 / (
     SELECT bl.speedup FROM users u JOIN blocks bl ON bl.id = u.block_id WHERE u.id = $3)) WHERE id = $1`,
  [booking.id, LATE_MINUTES * 60, booking.borrower_id]);

// Both people can use these after the yes and until the end of the loan. Nobody else can.
async function lockForMeeting(db, bookingId, userId) {
  const booking = await lockBooking(db, bookingId);
  if (![booking.borrower_id, booking.owner_id].includes(userId)) fail('NOT_YOURS', 'This is not your booking.');
  const open = booking.status === 'held' ? booking.confirmed_at && !booking.owner_out : ['out', 'late'].includes(booking.status);
  if (!open) fail('TOO_LATE', 'This booking is already closed.');
  return booking;
}
const sentBefore = async (db, bookingId, userId, what, note = null) => (await db.query(
  `SELECT 1 FROM events e JOIN bookings b ON b.id = e.booking_id
   WHERE b.id = $1 AND actor_id = $2 AND what = $3 AND ($4::text IS NULL OR (e.note = $4 AND e.id > ${CHAT_START}))`, [bookingId, userId, what, note])).rowCount;

// Either their own words ("text"), or a quick message ("kind"). Nobody has to share a phone number.
export function sendMessage(pool, { bookingId, userId, kind = null, text = null }) {
  return transaction(pool, async (db) => {
    const booking = await lockForMeeting(db, bookingId, userId);
    if (text) {
      const { rows: [sent] } = await db.query(
        `SELECT count(*)::int AS "all", count(*) FILTER (WHERE at > now() - interval '1 minute')::int AS recent
         FROM events WHERE booking_id = $1 AND actor_id = $2 AND what = 'message'`, [bookingId, userId]);
      if (sent.recent >= MESSAGES_A_MINUTE) fail('SLOW_DOWN', 'You are sending messages very fast. Please wait a minute.');
      if (sent.all >= MAX_MESSAGES) fail('TOO_MANY', 'You cannot send more messages for this booking.');
      return void await logEvent(db, { booking: bookingId, actor: userId, what: 'message', note: text });
    }
    const note = Object.hasOwn(MESSAGES, kind) ? MESSAGES[kind] : fail('BAD_INPUT', 'Write a message first.');
    if ((kind === 'returning') !== (booking.status !== 'held') || (kind === 'returning' && userId !== booking.borrower_id))
      fail('TOO_EARLY', 'You cannot send this message now.');
    if (booking.status === 'held' && booking.now < booking.starts - START_REMIND_MINUTES * 60_000)
      fail('TOO_EARLY', `You can send this from ${START_REMIND_MINUTES} minutes before the start.`);
    if (await sentBefore(db, bookingId, userId, 'message', note)) fail('ALREADY_SENT', 'You already sent this message.');
    if (kind === 'late') await extraTime(db, booking);
    await logEvent(db, { booking: bookingId, actor: userId, what: 'message', note });
  });
}

// Suggests another meeting place. A new suggestion from the other person replaces the open one.
export function suggestPlace(pool, { bookingId, userId, place }) {
  return transaction(pool, async (db) => {
    const booking = await lockForMeeting(db, bookingId, userId);
    if (place === booking.place) fail('BAD_INPUT', 'This is already the meeting place.');
    if (await sentBefore(db, bookingId, userId, 'place_asked') >= MAX_PLACES) fail('TOO_MANY', `You can suggest ${MAX_PLACES} places for one booking.`);
    await db.query('UPDATE bookings SET new_place = $2, new_place_by = $3 WHERE id = $1', [bookingId, place, userId]);
    await logEvent(db, { booking: bookingId, actor: userId, what: 'place_asked', note: place });
  });
}

// "place" is the one that they saw, so a yes never agrees to a place that changed a moment ago.
export function answerPlace(pool, { bookingId, userId, place, yes }) {
  return transaction(pool, async (db) => {
    const booking = await lockForMeeting(db, bookingId, userId);
    if (!booking.new_place || booking.new_place !== place || booking.new_place_by === userId) fail('TOO_LATE', 'This question has changed. Please look again.');
    await db.query('UPDATE bookings SET place = CASE WHEN $2 THEN new_place ELSE place END, new_place = NULL, new_place_by = NULL WHERE id = $1', [bookingId, yes]);
    if (yes && booking.status === 'held') await extraTime(db, booking);
    await logEvent(db, { booking: bookingId, actor: userId, what: yes ? 'place_agreed' : 'place_kept', note: place });
  });
}

// ---------- Pickup and return ----------

// The 4-digit code is worked out from a secret, so it is never stored in the database.
export function codeFor(secret, bookingId) {
  if (!secret) throw new Error('HANDOVER_SECRET is not set');
  const hash = createHmac('sha256', secret).update(`pickup:${bookingId}`).digest();
  return String(hash.readUInt32BE(0) % 10_000).padStart(4, '0');
}

// Only the borrower sees the code. The owner types it before they give the item, so there is always a record of who has it.
export async function pickupCode(pool, secret, { bookingId, userId }) {
  const { rowCount } = await pool.query(
    `SELECT 1 FROM bookings WHERE id = $1 AND borrower_id = $2 AND status = 'held' AND confirmed_at IS NOT NULL AND lower(during) <= now()`, [bookingId, userId]);
  if (!rowCount) fail('NO_CODE', 'Your code appears when it is time to pick up the item.');
  return codeFor(secret, bookingId);
}

// A request for now is for a number of minutes, so they count from the pickup and not from the yes. The loan never runs
// into the next booking of this item. If someone books it at this very moment, the old end stays.
async function countFromNow(db, booking) {
  await db.query('SAVEPOINT count_from_now');
  try {
    await db.query(
      `UPDATE bookings b SET during = tstzrange(lower(during), greatest(upper(during), least(now() + (upper(during) - lower(during)),
         (SELECT min(lower(t.during)) FROM taken t WHERE t.item_id = b.item_id AND lower(t.during) >= upper(b.during))))) WHERE id = $1`, [booking.id]);
  } catch (error) {
    if (error.code !== '23P01') throw error;
    await db.query('ROLLBACK TO SAVEPOINT count_from_now');
  }
}

// From now on the borrower has the item. "how" is set when nobody typed the code.
async function startLoan(db, booking, actor, how = null) {
  if (booking.ask_id && !booking.keep) await countFromNow(db, booking);
  await setStatus(db, booking, booking.keep ? 'returned' : 'out', { actor, note: how ?? (booking.keep ? 'Given away, nothing to return' : null) });
  if (booking.giveaway) await db.query('UPDATE items SET active = false WHERE id = $1', [booking.item_id]); // the owner doesn't have it any more
}

const withSomeoneElse = async (db, booking) => (await db.query(
  `SELECT 1 FROM bookings WHERE item_id = $1 AND id <> $2 AND status IN ('out', 'late', 'disputed')`, [booking.item_id, booking.id])).rowCount;

// "Did you hand it over?", when nobody typed the code. Both people answer for themselves:
//   the borrower has it            the loan starts, because nobody says this by mistake to their own cost
//   the owner did not give it      the item is free again
//   the owner gave it, but the borrower says no   an admin looks at it
// Otherwise we wait for the other answer, or for the time to run out (releaseMissed).
export function answerHandover(pool, { bookingId, userId, yes }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId), isOwner = booking.owner_id === userId;
    if (!isOwner && booking.borrower_id !== userId) fail('NOT_YOURS', 'This is not your booking.');
    if (booking.status !== 'held' || !booking.handover_asked || booking.owner_out) fail('TOO_LATE', 'This question is already settled.');
    if (yes && await withSomeoneElse(db, booking)) fail('STILL_OUT', 'The last borrower has not returned this item yet.');
    const column = isOwner ? 'owner_gave' : 'borrower_got';
    await db.query(`UPDATE bookings SET ${column} = $2 WHERE id = $1`, [bookingId, yes]);
    const { owner_gave: gave, borrower_got: got } = { ...booking, [column]: yes };

    if (got) return startLoan(db, booking, userId, 'Without the code. The borrower says that they have it');
    if (gave === false) return freeMissed(db, booking);
    if (gave && got === false) return setStatus(db, booking, 'disputed', { actor: userId, note: 'The owner says that they gave it, and the borrower says no' });
    await logEvent(db, { booking: bookingId, actor: userId, what: gave ? 'says_gave' : 'says_not_got' });
  });
}

// The other answer to that question: they are still on the way to each other. Both get the full pickup time again.
// Each person can say this once, so an item can't wait forever.
export function stillMeeting(pool, { bookingId, userId }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    if (![booking.owner_id, booking.borrower_id].includes(userId)) fail('NOT_YOURS', 'This is not your booking.');
    if (booking.status !== 'held' || !booking.handover_asked || booking.owner_out) fail('TOO_LATE', 'This question is already settled.');
    if (userId === booking.borrower_id) answerFirst(booking);
    if (await sentBefore(db, bookingId, userId, 'still_meeting')) fail('ALREADY_SENT', 'You already asked for more time.');
    await db.query(
      `UPDATE bookings SET handover_asked = false, owner_gave = NULL, borrower_got = NULL, collect_by = now() + make_interval(secs => $2 / (
         SELECT bl.speedup FROM users u JOIN blocks bl ON bl.id = u.block_id WHERE u.id = $3)) WHERE id = $1`,
      [bookingId, COLLECT_SECONDS, booking.borrower_id]);
    await logEvent(db, { booking: bookingId, actor: userId, what: 'still_meeting' });
  });
}

// The owner types the borrower's code. A wrong code is returned rather than thrown,
// because throwing would undo the attempt counter.
export async function handOver(pool, secret, { bookingId, userId, code }) {
  try {
    return await transaction(pool, async (db) => {
      const booking = await lockBooking(db, bookingId);
      if (booking.owner_id !== userId) fail('NOT_YOURS', 'Only the owner can hand this over.');
      if (booking.status !== 'held' || !booking.confirmed_at || booking.owner_out || booking.now < booking.starts || booking.now > booking.collect_by)
        fail('CANNOT_HAND_OVER', 'This item is not waiting to be picked up.');

      const typed = Buffer.from(String(code)), expected = Buffer.from(codeFor(secret, bookingId));
      if (typed.length === expected.length && timingSafeEqual(typed, expected)) {
        await startLoan(db, booking, userId);
        return { handedOver: true };
      }
      const wrong = booking.wrong_codes + 1;
      await db.query('UPDATE bookings SET wrong_codes = $2 WHERE id = $1', [bookingId, wrong]);
      if (wrong >= MAX_WRONG_CODES) await release(db, booking, { actor: userId, note: 'Too many wrong codes' });
      return { handedOver: false, attemptsLeft: MAX_WRONG_CODES - wrong };
    });
  } catch (error) {
    if (error.code === '23505') fail('STILL_OUT', 'The app thinks that the last borrower still has it. If you have it back, open that loan in Activity and tap "I got it back" first.');
    throw error;
  }
}

// The borrower says that they gave it back, for when the owner forgets to confirm. They can borrow again at once.
// The item stays out until the owner agrees or a day has passed, because only the owner knows if they have it.
export function saysReturned(pool, { bookingId, userId }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    if (booking.borrower_id !== userId) fail('NOT_YOURS', 'This is not your booking.');
    if (!['out', 'late'].includes(booking.status)) fail('NOT_OUT', 'This item is not out right now.');
    if (booking.claimed_back_at) return;
    await db.query('UPDATE bookings SET claimed_back_at = now() WHERE id = $1', [bookingId]);
    await logEvent(db, { booking: bookingId, actor: userId, what: 'says_returned' });
  });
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
    if (!isAdmin) fail('ADMIN_ONLY', 'Only an admin can settle this.');
    checkNotOwnCase(adminId, booking.owner_id, booking.borrower_id);
    if (!['out', 'late', 'disputed'].includes(booking.status)) fail('NOT_OUT', 'This item is not out right now.');
    await setStatus(db, booking, outcome, { actor: adminId, note });
    if (outcome === 'lost') await db.query('UPDATE items SET active = false WHERE id = $1', [booking.item_id]);
  });
}

// ---------- Called by the worker when time runs out ----------

const MISSED = 'Nobody recorded the pickup';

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

// Nobody typed the code in time. Maybe they met and forgot it, so we ask both before we free the item.
export async function releaseMissed(db, bookingId) {
  const booking = await lockBooking(db, bookingId);
  if (booking.confirmed_at && !booking.owner_out && !booking.handover_asked) {
    await db.query(
      `UPDATE bookings b SET handover_asked = true, collect_by = now() + make_interval(secs => $2 / bl.speedup)
       FROM users u JOIN blocks bl ON bl.id = u.block_id WHERE b.id = $1 AND u.id = b.borrower_id`, [bookingId, HANDOVER_SECONDS]);
    return void await logEvent(db, { booking: bookingId, what: 'handover_asked' });
  }
  // The owner says that they gave it, and the borrower is silent. Silence must not be a way to keep an item.
  if (booking.owner_gave && !await withSomeoneElse(db, booking))
    return void await startLoan(db, booking, null, 'Without the code. The owner says that they gave it, and the borrower did not answer');
  await freeMissed(db, booking);
}

// The app can't tell whose fault it was, so it frees the item and blames nobody.
// It asks other people once. After a second missed pickup, the borrower must ask again themselves.
async function freeMissed(db, booking) {
  await setStatus(db, booking, 'released', { note: MISSED });
  if (!booking.ask_id) return;
  const { rowCount: missed } = await db.query('SELECT 1 FROM events WHERE ask_id = $1 AND note = $2', [booking.ask_id, MISSED]);
  if (missed === 1) await reopenAsk(db, booking.ask_id);
}

// The owner had a day to disagree with "I returned it".
export async function closeClaim(db, bookingId) {
  await setStatus(db, await lockBooking(db, bookingId), 'returned', { note: 'The borrower returned it, and the owner did not disagree' });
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

// The owner didn't answer the request in time.
export async function requestUnanswered(db, bookingId) {
  await ownerIsOut(db, await lockBooking(db, bookingId), { note: 'The owner did not answer' });
}

// The owner went away after they said yes.
export async function ownerAway(db, bookingId) {
  await ownerIsOut(db, await lockBooking(db, bookingId), { note: 'The owner is away' });
}

// The owner said yes long ago, so we ask again. They have half of the time that is left.
export async function askStillOk(db, bookingId) {
  await db.query('UPDATE bookings SET check_by = now() + (lower(during) - now()) / 2 WHERE id = $1', [bookingId]);
  await logEvent(db, { booking: bookingId, what: 'check' });
}

// No answer to that. We cancel nothing, but we tell the borrower and look for a backup.
export async function markUnsure(db, bookingId) {
  await db.query('UPDATE bookings SET unsure = true, check_by = NULL, repair_at = now() WHERE id = $1', [bookingId]);
  await logEvent(db, { booking: bookingId, what: 'unsure' });
}
