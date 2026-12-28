// Everything a phone needs to draw its screens. The website asks for this every 2 seconds.
import { codeFor } from './bookings.js';
import { UNIT_LOST } from './planner.js';

const BOOKINGS = `
  SELECT b.id, b.status, b.collect_by AS "collectBy", lower(b.during) AS starts, upper(b.during) AS ends, b.ask_id AS "askId",
         lower(b.during) <= now() AS started, b.moves > 0 AS moved, b.status = 'held' AND ${UNIT_LOST} AS looking, t.name AS item, i.club, i.owner_id, b.borrower_id,
         other.id AS "personId", other.name AS person, other.room
  FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id`;
const CURRENT = `b.status IN ('held', 'out', 'late', 'disputed') ORDER BY lower(b.during)`;

export async function home(pool, secret, user) {
  const [ask, incoming, borrowing, lending] = await Promise.all([
    // My latest request. It stays for a while after it ends, so the screen can say what happened.
    pool.query(
      `SELECT a.id, a.status, a.round, a.minutes, a.next_round_at AS "nextRoundAt", t.name AS item,
              (SELECT count(*)::int FROM pings WHERE ask_id = a.id) AS asked
       FROM asks a JOIN item_types t ON t.id = a.type_id
       WHERE a.asker_id = $1 AND a.created_at > now() - interval '12 hours' ORDER BY a.id DESC LIMIT 1`, [user.id]),
    // Requests waiting for my answer. For private items the name stays hidden until someone says yes.
    pool.query(
      `SELECT a.id, a.minutes, t.name AS item, t.discreet, p.reason, p.sent_at AS "sentAt",
              CASE WHEN t.discreet THEN NULL ELSE u.name END AS person
       FROM pings p JOIN asks a ON a.id = p.ask_id JOIN item_types t ON t.id = a.type_id JOIN users u ON u.id = a.asker_id
       WHERE p.user_id = $1 AND p.status = 'waiting' AND a.status = 'open' ORDER BY p.sent_at`, [user.id]),
    pool.query(`${BOOKINGS} JOIN users other ON other.id = i.owner_id WHERE b.borrower_id = $1 AND ${CURRENT}`, [user.id]),
    pool.query(`${BOOKINGS} JOIN users other ON other.id = b.borrower_id WHERE i.owner_id = $1
      AND NOT EXISTS (SELECT 1 FROM refusals WHERE booking_id = b.id AND owner_id = $1) AND ${CURRENT}`, [user.id]),
  ]);

  const clean = ({ owner_id, borrower_id, ...booking }) => booking;
  return {
    now: new Date(),
    me: { id: user.id, name: user.name, room: user.room, role: user.role, quiet: user.quiet, discreetHelper: user.discreet_helper, blocked: user.blocked },
    ask: ask.rows[0] ?? null,
    incoming: incoming.rows,
    // Only the borrower ever receives the pickup code.
    borrowing: borrowing.rows.map((b) => ({ ...clean(b), code: b.status === 'held' && b.started && !b.looking ? codeFor(secret, b.id) : null })),
    lending: lending.rows.map(clean),
  };
}
