// Reports, and what a block's admin can do when something goes wrong.
import { finishAsk, lockAsk } from './asks.js';
import { lockBooking, release, setStatus } from './bookings.js';
import { logEvent, transaction } from './db.js';
import { refuse } from './planner.js';
import { fail } from './rules.js';

// Admins can only act inside their own block.
async function checkAdmin(db, adminId, userId = adminId) {
  const { rows: [person] } = await db.query(
    `SELECT u.id, u.name, u.role FROM users a JOIN users u ON u.block_id = a.block_id
     WHERE a.id = $1 AND a.role = 'admin' AND NOT a.blocked AND u.id = $2`, [adminId, userId]);
  return person ?? fail('ADMIN_ONLY', 'Only an admin can do this.');
}

// Someone who was asked can report the request, for example for a rude description. They don't learn who wrote it.
export async function reportAsk(pool, { askId, reporterId, reason }) {
  const { rows: [ask] } = await pool.query(
    'SELECT a.asker_id FROM asks a JOIN pings p ON p.ask_id = a.id WHERE a.id = $1 AND p.user_id = $2', [askId, reporterId]);
  if (!ask) fail('NOT_ASKED', 'You were not asked about this one.');
  await reportPerson(pool, { reporterId, reportedId: ask.asker_id, reason });
}

export async function reportPerson(pool, { reporterId, reportedId, reason }) {
  if (reporterId === reportedId) fail('BAD_INPUT', 'You cannot report yourself.');
  // You can report someone only if the app has brought the two of you together.
  const { rows: [report] } = await pool.query(
    `INSERT INTO reports (reporter_id, reported_id, reason)
     SELECT $1, $2, $3 WHERE EXISTS (
       SELECT 1 FROM bookings b JOIN items i ON i.id = b.item_id
       WHERE (b.borrower_id = $1 AND i.owner_id = $2) OR (b.borrower_id = $2 AND i.owner_id = $1)
       UNION ALL
       SELECT 1 FROM asks a JOIN pings p ON p.ask_id = a.id WHERE a.asker_id = $2 AND p.user_id = $1)
     AND NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = $1 AND reported_id = $2 AND status = 'open')
     RETURNING id`, [reporterId, reportedId, reason]);
  if (!report) fail('CANNOT_REPORT', 'You already reported this person, or you have not dealt with them yet.');
  return report;
}

export async function adminOverview(pool, adminId) {
  await checkAdmin(pool, adminId);
  const { rows: reports } = await pool.query(
    `SELECT r.id, r.reason, r.created_at, r.reported_id, u.name AS reported, w.name AS reporter, u.blocked
     FROM reports r JOIN users u ON u.id = r.reported_id JOIN users w ON w.id = r.reporter_id
     WHERE r.status = 'open' AND u.block_id = (SELECT block_id FROM users WHERE id = $1) ORDER BY r.id`, [adminId]);
  const { rows: bookings } = await pool.query(
    `SELECT b.id, b.status, t.name AS item, o.name AS owner, o.id AS "ownerId", p.name AS borrower, p.id AS "borrowerId", lower(b.during) AS starts, upper(b.during) AS ends,
            (SELECT json_agg(json_build_object('what', e.what, 'note', e.note, 'at', e.at) ORDER BY e.id)
             FROM events e WHERE e.booking_id = b.id) AS history
     FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
     JOIN users o ON o.id = i.owner_id JOIN users p ON p.id = b.borrower_id
     WHERE b.status IN ('held', 'out', 'late', 'disputed') AND o.block_id = (SELECT block_id FROM users WHERE id = $1)
     ORDER BY array_position(ARRAY['disputed', 'late', 'out', 'held'], b.status), b.id`, [adminId]);
  // Everyone who can't borrow until an admin allows it.
  const { rows: stopped } = await pool.query(
    `SELECT u.id, u.name, u.blocked, (SELECT string_agg(t.name, ', ') FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
              WHERE b.borrower_id = u.id AND b.status = 'lost' AND NOT b.forgiven) AS lost
     FROM users u WHERE u.block_id = (SELECT block_id FROM users WHERE id = $1)
       AND (u.blocked OR EXISTS (SELECT 1 FROM bookings WHERE borrower_id = u.id AND status = 'lost' AND NOT forgiven)) ORDER BY u.name`, [adminId]);
  return { reports, bookings, stopped };
}

export function dismissReport(pool, { reportId, adminId }) {
  return transaction(pool, async (db) => {
    const { rows: [report] } = await db.query(`SELECT * FROM reports WHERE id = $1 AND status = 'open' FOR UPDATE`, [reportId]);
    if (!report) fail('NOT_FOUND', 'This report is already closed.');
    await checkAdmin(db, adminId, report.reported_id);
    await db.query(`UPDATE reports SET status = 'dismissed', handled_by = $2 WHERE id = $1`, [reportId, adminId]);
  });
}

// Frees an item that is waiting for pickup, and helps the borrower find another one.
export function adminRelease(pool, { bookingId, adminId, note }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    await checkAdmin(db, adminId, booking.owner_id);
    if (booking.status !== 'held') fail('TOO_LATE', 'This item is not waiting for pickup.');
    await release(db, booking, { actor: adminId, note });
  });
}

// Lets someone borrow again after a block or a lost item.
export function allowPerson(pool, { userId, adminId }) {
  return transaction(pool, async (db) => {
    await checkAdmin(db, adminId, userId);
    await db.query('UPDATE users SET blocked = false WHERE id = $1', [userId]);
    await db.query(`UPDATE bookings SET forgiven = true WHERE borrower_id = $1 AND status = 'lost'`, [userId]);
  });
}

// Blocking someone also ends whatever they had going, so nobody is left waiting for them.
// Items that are already out stay on record until they come back.
export function blockPerson(pool, { userId, adminId }) {
  return transaction(pool, async (db) => {
    const person = await checkAdmin(db, adminId, userId);
    if (person.role === 'admin') fail('ADMIN_ONLY', 'An admin cannot be blocked here.');
    await db.query('UPDATE users SET blocked = true WHERE id = $1', [userId]);
    await db.query(`UPDATE reports SET status = 'blocked', handled_by = $2 WHERE reported_id = $1 AND status = 'open'`, [userId, adminId]);

    const { rows: asks } = await db.query(`SELECT id FROM asks WHERE asker_id = $1 AND status = 'open'`, [userId]);
    for (const { id } of asks) {
      const ask = await lockAsk(db, id);
      if (ask.status !== 'open') continue;
      await finishAsk(db, ask, 'cancelled');
      await logEvent(db, { ask: id, actor: adminId, what: 'cancelled', note: 'The person was blocked' });
    }
    await db.query(`UPDATE pings SET status = 'cleared' WHERE user_id = $1 AND status = 'waiting'`, [userId]);

    const { rows: held } = await db.query(
      `SELECT b.id FROM bookings b JOIN items i ON i.id = b.item_id
       WHERE b.status = 'held' AND $1 IN (b.borrower_id, i.owner_id) ORDER BY b.id`, [userId]);
    for (const { id } of held) {
      const booking = await lockBooking(db, id);
      if (booking.status !== 'held') continue;
      const why = { actor: adminId, note: 'The person was blocked' };
      // Someone who booked a type keeps the booking: the planner sees that this owner is out and finds another.
      if (booking.owner_id === userId && booking.any_unit) await refuse(db, booking, why);
      else if (booking.owner_id === userId) await release(db, booking, why);
      else await setStatus(db, booking, 'cancelled', why);
    }
  });
}
