// Everything a phone needs to draw its screens. The website asks for this every 2 seconds.
import { codeFor } from './bookings.js';
import { UNIT_LOST } from './planner.js';

const BOOKINGS = `
  SELECT b.id, b.status, b.collect_by AS "collectBy", lower(b.during) AS starts, upper(b.during) AS ends, b.ask_id AS "askId",
         lower(b.during) <= now() AS started, b.moves > 0 AS moved, b.status = 'held' AND ${UNIT_LOST} AS looking, t.name AS item, i.type_id AS "typeId", t.consumable, i.model, i.club, i.owner_id, b.borrower_id,
         b.note, b.claimed_back_at IS NOT NULL AS "saysReturned", COALESCE(NULLIF(b.place, ''), NULLIF(owner.place, ''), '') AS place,
         CASE WHEN b.confirmed_at IS NOT NULL OR i.owner_id = $1 THEN i.note ELSE '' END AS "itemNote",
         b.confirmed_at IS NOT NULL AS confirmed, b.answer_by AS "answerBy", b.status = 'held' AND (b.check_by IS NOT NULL OR b.unsure) AS "stillOk", b.unsure,
         other.id AS "personId", other.name AS person, CASE WHEN b.confirmed_at IS NOT NULL THEN other.room END AS room
  FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id JOIN users owner ON owner.id = i.owner_id`;
const CURRENT = `b.status IN ('held', 'out', 'late', 'disputed') ORDER BY lower(b.during)`;

export async function home(pool, secret, user) {
  const [ask, incoming, borrowing, lending, plans, past] = await Promise.all([
    // My latest request. It stays for a while after it ends, so the screen can say what happened.
    pool.query(
      `SELECT a.id, a.status, a.round, a.minutes, a.next_round_at AS "nextRoundAt", t.name AS item, a.type_id AS "typeId", a.model, a.note, a.place,
              (SELECT count(*)::int FROM pings WHERE ask_id = a.id) AS asked
       FROM asks a JOIN item_types t ON t.id = a.type_id
       WHERE a.asker_id = $1 AND a.created_at > now() - interval '12 hours' ORDER BY a.id DESC LIMIT 1`, [user.id]),
    // Requests waiting for my answer. They show no name, so nobody can use a listed item to learn who is where.
    pool.query(
      `SELECT a.id, a.minutes, t.name AS item, t.discreet, a.model, a.note, a.place, p.reason, p.sent_at AS "sentAt"
       FROM pings p JOIN asks a ON a.id = p.ask_id JOIN item_types t ON t.id = a.type_id
       WHERE p.user_id = $1 AND p.status = 'waiting' AND a.status = 'open' ORDER BY p.sent_at`, [user.id]),
    pool.query(`${BOOKINGS} JOIN users other ON other.id = i.owner_id WHERE b.borrower_id = $1 AND ${CURRENT}`, [user.id]),
    pool.query(`${BOOKINGS} JOIN users other ON other.id = b.borrower_id WHERE i.owner_id = $1
      AND NOT EXISTS (SELECT 1 FROM refusals WHERE booking_id = b.id AND owner_id = $1) AND ${CURRENT}`, [user.id]),
    // Plans that wait for my yes or no, as the borrower or as the new owner.
    pool.query(
      `SELECT p.id AS "planId", m.booking_id AS "bookingId", p.answer_by AS "answerBy", t.name AS item, i.model, i.note AS "itemNote", b.note, b.place,
              CASE WHEN b.borrower_id = $1 THEN 'borrower' ELSE 'owner' END AS role, p.booking_id <> b.id AS "toHelpSomeone",
              CASE WHEN b.borrower_id = $1 THEN o.name ELSE k.name END AS person, lower(b.during) AS starts, upper(b.during) AS ends
       FROM plans p JOIN plan_moves m ON m.plan_id = p.id JOIN bookings b ON b.id = m.booking_id JOIN items i ON i.id = m.to_item_id
       JOIN item_types t ON t.id = i.type_id JOIN users o ON o.id = i.owner_id JOIN users k ON k.id = b.borrower_id
       WHERE p.status = 'asking' AND p.answer_by > now()
         AND ((b.borrower_id = $1 AND m.borrower_yes IS NULL) OR (i.owner_id = $1 AND m.owner_yes IS NULL)) ORDER BY p.id, m.booking_id`, [user.id]),
    pool.query(
      `SELECT b.id, b.status, t.name AS item, i.owner_id = $1 AS lent, other.id AS "personId", other.name AS person, upper(b.during) AS ends
       FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
       JOIN users other ON other.id = CASE WHEN i.owner_id = $1 THEN b.borrower_id ELSE i.owner_id END
       WHERE $1 IN (b.borrower_id, i.owner_id) AND b.status IN ('returned', 'lost') ORDER BY b.id DESC LIMIT 10`, [user.id]),
  ]);

  const clean = ({ owner_id, borrower_id, ...booking }) => booking;
  return {
    now: new Date(),
    me: { id: user.id, name: user.name, room: user.room, place: user.place, role: user.role, quiet: user.quiet,
      awayUntil: user.away_until > new Date() ? user.away_until : null, discreetHelper: user.discreet_helper, blocked: user.blocked },
    ask: ask.rows[0] ?? null,
    incoming: incoming.rows,
    plans: plans.rows,
    // Only the borrower ever receives the pickup code.
    borrowing: borrowing.rows.map((b) => ({ ...clean(b), code: b.status === 'held' && b.confirmed && b.started && !b.looking ? codeFor(secret, b.id) : null })),
    lending: lending.rows.map(clean),
    past: past.rows,
  };
}
