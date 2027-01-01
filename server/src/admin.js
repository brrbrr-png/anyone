// Reports, and what a block's admin can do when something goes wrong.
import { GROUPS } from '../db/item-types.js';
import { finishAsk, lockAsk } from './asks.js';
import { lockBooking, release, setStatus } from './bookings.js';
import { forgetChatsOf, REPORTED } from './chat.js';
import { logEvent, transaction } from './db.js';
import { refuse } from './planner.js';
import { checkNotOwnCase, fail } from './rules.js';

// Admins can only act inside their own block.
async function checkAdmin(db, adminId, userId = adminId) {
  const { rows: [person] } = await db.query(
    `SELECT u.id, u.name, u.role FROM users a JOIN users u ON u.block_id = a.block_id
     WHERE a.id = $1 AND a.role = 'admin' AND NOT a.blocked AND u.id = $2`, [adminId, userId]);
  return person ?? fail('ADMIN_ONLY', 'Only an admin can do this.');
}

// Someone who sees a request can report it, for example for a rude description. They don't learn who wrote it.
export async function reportAsk(pool, { askId, reporterId, reason }) {
  const { rows: [ask] } = await pool.query(
    `SELECT a.asker_id FROM asks a JOIN users asker ON asker.id = a.asker_id JOIN item_types t ON t.id = a.type_id JOIN users me ON me.id = $2
     WHERE a.id = $1 AND (EXISTS (SELECT 1 FROM pings WHERE ask_id = a.id AND user_id = $2)
       OR (a.status = 'open' AND NOT t.discreet AND asker.block_id = me.block_id))`, [askId, reporterId]);
  if (!ask) fail('NOT_ASKED', 'You were not asked about this one.');
  await reportPerson(pool, { reporterId, reportedId: ask.asker_id, reason, sawRequest: true });
}

export async function reportPerson(pool, { reporterId, reportedId, reason, sawRequest = false }) {
  if (reporterId === reportedId) fail('BAD_INPUT', 'You cannot report yourself.');
  // You can report someone only if the app has brought the two of you together.
  const { rows: [report] } = await pool.query(
    `INSERT INTO reports (reporter_id, reported_id, reason)
     SELECT $1, $2, $3 WHERE ($4 OR EXISTS (
       SELECT 1 FROM bookings b JOIN items i ON i.id = b.item_id
       WHERE (b.borrower_id = $1 AND i.owner_id = $2) OR (b.borrower_id = $2 AND i.owner_id = $1)
       UNION ALL
       SELECT 1 FROM asks a JOIN pings p ON p.ask_id = a.id WHERE (a.asker_id = $2 AND p.user_id = $1)
          OR (a.asker_id = $1 AND p.user_id = $2 AND p.offer_at IS NOT NULL)))
     AND NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = $1 AND reported_id = $2 AND status = 'open')
     RETURNING id`, [reporterId, reportedId, reason, sawRequest]);
  if (!report) fail('CANNOT_REPORT', 'You already reported this person, or you have not dealt with them yet.');
  await logEvent(pool, { actor: reporterId, what: 'reported' }); // tells the admins
  return report;
}

// What an admin reads about a private item.
const SHOWN_NAME = `CASE WHEN t.discreet THEN 'Private item' ELSE t.name END`;

// How many things wait for an admin. The bell shows it.
export const adminWork = async (db, blockId) => (await db.query(
  `SELECT (SELECT count(*)::int FROM bookings b JOIN items i ON i.id = b.item_id JOIN users o ON o.id = i.owner_id WHERE b.status = 'disputed' AND o.block_id = $1) AS problems,
          (SELECT count(*)::int FROM reports r JOIN users u ON u.id = r.reported_id WHERE r.status = 'open' AND u.block_id = $1) AS reports,
          (SELECT count(*)::int FROM suggestions s JOIN users u ON u.id = s.user_id WHERE s.status = 'open' AND u.block_id = $1) AS items`, [blockId])).rows[0];

export async function adminOverview(pool, adminId) {
  await checkAdmin(pool, adminId);
  const { rows: reports } = await pool.query(
    `SELECT r.id, r.created_at, r.reported_id, u.name AS reported, u.blocked, $1 IN (r.reporter_id, r.reported_id) AS mine, -- then another admin decides
            -- an admin does not learn who reported them. The words could also show it
            r.reported_id = $1 AS "aboutMe", CASE WHEN r.reported_id <> $1 THEN w.name END AS reporter, CASE WHEN r.reported_id <> $1 THEN r.reason END AS reason,
            -- what these two wrote to each other, for whoever decides
            CASE WHEN $1 NOT IN (r.reporter_id, r.reported_id) THEN (SELECT json_agg(json_build_object('who', s.name, 'text', e.note, 'at', e.at) ORDER BY e.id)
              FROM events e JOIN bookings b ON b.id = e.booking_id JOIN items i ON i.id = b.item_id JOIN users s ON s.id = e.actor_id
              WHERE e.what = 'message' AND r.reporter_id IN (b.borrower_id, i.owner_id) AND r.reported_id IN (b.borrower_id, i.owner_id)) END AS messages
     FROM reports r JOIN users u ON u.id = r.reported_id JOIN users w ON w.id = r.reporter_id
     WHERE r.status = 'open' AND u.block_id = (SELECT block_id FROM users WHERE id = $1) ORDER BY r.id`, [adminId]);
  const { rows: bookings } = await pool.query(
    `SELECT b.id, b.status, ${SHOWN_NAME} AS item, $1 IN (b.borrower_id, i.owner_id) AS mine, t.consumable OR i.giveaway AS keep, o.name AS owner, o.id AS "ownerId", p.name AS borrower, p.id AS "borrowerId", lower(b.during) AS starts, upper(b.during) AS ends,
            (SELECT json_agg(json_build_object('what', e.what, 'note', e.note, 'at', e.at, 'who', CASE WHEN e.what = 'message' THEN (SELECT name FROM users WHERE id = e.actor_id) END) ORDER BY e.id)
             -- what people write to each other is private, until one of them asks for help
             FROM events e WHERE e.booking_id = b.id AND (e.what <> 'message' OR b.status = 'disputed' OR (${REPORTED} AND $1 NOT IN (b.borrower_id, i.owner_id)))) AS history
     FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
     JOIN users o ON o.id = i.owner_id JOIN users p ON p.id = b.borrower_id
     WHERE b.status IN ('held', 'out', 'late', 'disputed') AND o.block_id = (SELECT block_id FROM users WHERE id = $1)
     ORDER BY array_position(ARRAY['disputed', 'late', 'out', 'held'], b.status), b.id`, [adminId]);
  // Everyone who can't borrow until an admin allows it.
  const { rows: stopped } = await pool.query(
    `SELECT u.id, u.name, u.blocked, u.id = $1 AS mine, (SELECT string_agg(${SHOWN_NAME}, ', ') FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
              WHERE b.borrower_id = u.id AND b.status = 'lost' AND NOT b.forgiven) AS lost
     FROM users u WHERE u.block_id = (SELECT block_id FROM users WHERE id = $1)
       AND (u.blocked OR EXISTS (SELECT 1 FROM bookings WHERE borrower_id = u.id AND status = 'lost' AND NOT forgiven)) ORDER BY u.name`, [adminId]);
  const { rows: suggestions } = await pool.query(
    `SELECT s.id, s.name, s.group_name AS "group", u.name AS person FROM suggestions s JOIN users u ON u.id = s.user_id
     WHERE s.status = 'open' AND u.block_id = (SELECT block_id FROM users WHERE id = $1) ORDER BY s.id`, [adminId]);
  // All hostels. In the rest of the app, people see only the ones where they can live.
  const { rows: areas } = await pool.query(
    'SELECT id, name, gender FROM areas WHERE block_id = (SELECT block_id FROM users WHERE id = $1) ORDER BY length(name), name', [adminId]);
  return { reports, bookings, stopped, suggestions, areas };
}

export function dismissReport(pool, { reportId, adminId }) {
  return transaction(pool, async (db) => {
    const { rows: [report] } = await db.query(`SELECT * FROM reports WHERE id = $1 AND status = 'open' FOR UPDATE`, [reportId]);
    if (!report) fail('NOT_FOUND', 'This report is already closed.');
    await checkAdmin(db, adminId, report.reported_id);
    checkNotOwnCase(adminId, report.reporter_id, report.reported_id);
    await db.query(`UPDATE reports SET status = 'dismissed', handled_by = $2 WHERE id = $1`, [reportId, adminId]);
    await forgetChatsOf(db, report.reporter_id, report.reported_id);
  });
}

// Frees an item that is waiting for pickup, and helps the borrower find another one.
export function adminRelease(pool, { bookingId, adminId, note }) {
  return transaction(pool, async (db) => {
    const booking = await lockBooking(db, bookingId);
    await checkAdmin(db, adminId, booking.owner_id);
    checkNotOwnCase(adminId, booking.owner_id, booking.borrower_id);
    if (booking.status !== 'held') fail('TOO_LATE', 'This item is not waiting for pickup.');
    await release(db, booking, { actor: adminId, note });
  });
}

// Lets someone borrow again after a block or a lost item.
export function allowPerson(pool, { userId, adminId }) {
  return transaction(pool, async (db) => {
    await checkAdmin(db, adminId, userId);
    checkNotOwnCase(adminId, userId);
    await db.query('UPDATE users SET blocked = false WHERE id = $1', [userId]);
    await db.query(`UPDATE bookings SET forgiven = true WHERE borrower_id = $1 AND status = 'lost'`, [userId]);
  });
}

// For someone who chose the wrong gender by mistake. Nobody can change their own, not even an admin.
// A hostel for the other gender no longer fits, so then they choose a new one.
export function correctGender(pool, { adminId, email, gender }) {
  return transaction(pool, async (db) => {
    await checkAdmin(db, adminId);
    const { rows: [person] } = await db.query(
      `SELECT id, name FROM users WHERE email = $2 AND block_id = (SELECT block_id FROM users WHERE id = $1) FOR UPDATE`, [adminId, email.toLowerCase()]);
    if (!person) fail('NOT_FOUND', 'Nobody on your campus uses this email.');
    checkNotOwnCase(adminId, person.id);
    await db.query(
      `UPDATE users SET gender = $2, discreet_helper = discreet_helper AND $2 = 'female',
         area_id = (SELECT id FROM areas WHERE id = users.area_id AND (gender IS NULL OR gender = $2)) WHERE id = $1`, [person.id, gender]);
    return { name: person.name };
  });
}

// Blocking someone also ends whatever they had going, so nobody is left waiting for them.
// Items that are already out stay on record until they come back.
export function blockPerson(pool, { userId, adminId }) {
  return transaction(pool, async (db) => {
    const person = await checkAdmin(db, adminId, userId);
    if (person.role === 'admin') fail('ADMIN_ONLY', 'An admin cannot be blocked here.');
    await db.query('UPDATE users SET blocked = true WHERE id = $1', [userId]);
    const { rows: closed } = await db.query(`UPDATE reports SET status = 'blocked', handled_by = $2 WHERE reported_id = $1 AND status = 'open' RETURNING reporter_id`, [userId, adminId]);
    for (const { reporter_id: reporter } of closed) await forgetChatsOf(db, reporter, userId);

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

// ---------- What this campus has ----------

// Adds a suggested item to the list of this campus, or refuses it. The admin can correct the name and the group.
export function answerSuggestion(pool, { suggestionId, adminId, add, name, group }) {
  return transaction(pool, async (db) => {
    const { rows: [suggestion] } = await db.query(
      `SELECT s.*, u.block_id FROM suggestions s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND s.status = 'open' FOR UPDATE OF s`, [suggestionId]);
    if (!suggestion) fail('NOT_FOUND', 'This suggestion is already closed.');
    await checkAdmin(db, adminId, suggestion.user_id);
    let typeId = null;
    if (add) {
      if (!Object.hasOwn(GROUPS, group)) fail('BAD_INPUT', 'Choose a group.');
      const { rows: [type] } = await db.query(
        `INSERT INTO item_types (name, group_name, block_id) SELECT $1, $2, $3
         WHERE NOT EXISTS (SELECT 1 FROM item_types WHERE lower(name) = lower($1) AND (block_id IS NULL OR block_id = $3)) RETURNING id`,
        [name, group, suggestion.block_id]);
      if (!type) fail('ALREADY_THERE', 'An item with this name is already in the list.');
      typeId = type.id;
    }
    await db.query('UPDATE suggestions SET status = $2, type_id = $3, handled_by = $4 WHERE id = $1', [suggestionId, add ? 'added' : 'refused', typeId, adminId]);
  });
}

// The hostels of this campus, for women, for men, or for everyone (null). Without an id it adds one. With an empty name it removes one that nobody uses.
export function saveArea(pool, { areaId = null, adminId, name, gender = null }) {
  return transaction(pool, async (db) => {
    await checkAdmin(db, adminId);
    const { rows: [{ block_id: blockId }] } = await db.query('SELECT block_id FROM users WHERE id = $1', [adminId]);
    const { rowCount } = areaId === null ? await db.query('INSERT INTO areas (block_id, name, gender) VALUES ($1, $2, $3)', [blockId, name, gender])
      : name ? await db.query('UPDATE areas SET name = $3 WHERE id = $1 AND block_id = $2', [areaId, blockId, name])
        : await db.query('DELETE FROM areas WHERE id = $1 AND block_id = $2', [areaId, blockId]);
    if (!rowCount) fail('NOT_FOUND', 'This place is not in your list.');
  }).catch((error) => {
    if (error.code === '23505') fail('ALREADY_THERE', 'This name is already in the list.');
    if (error.code === '23503') fail('IN_USE', 'People already use this place, so you can only change its name.');
    throw error;
  });
}
