// Everything a phone needs to draw its screens. The website asks for this every 2 seconds.
import { adminWork } from './admin.js';
import { countOpenRequests, WOULD_KEEP } from './asks.js';
import { CHAT_START, codeFor } from './bookings.js';
import { UNIT_LOST } from './planner.js';
import { NEVER_WITH } from './rules.js';

const BOOKINGS = `
  SELECT b.id, b.status, b.collect_by AS "collectBy", lower(b.during) AS starts, upper(b.during) AS ends, b.ask_id AS "askId",
         lower(b.during) <= now() AS started, b.moves > 0 AS moved, b.status = 'held' AND ${UNIT_LOST} AS looking, t.name AS item, i.type_id AS "typeId", t.consumable OR i.giveaway AS keep, i.model, i.club, i.owner_id, b.borrower_id,
         b.new_place AS "newPlace", b.new_place_by = $1 AS "newPlaceMine",
         -- what both people said since the yes, or since the pickup
         COALESCE((SELECT json_agg(json_build_object('what', e.what, 'text', e.note, 'mine', e.actor_id = $1, 'at', e.at) ORDER BY e.id) FROM events e
           WHERE e.booking_id = b.id AND e.what IN ('message', 'place_asked', 'place_agreed', 'place_kept') AND e.actor_id IN ($1, other.id) AND e.id > ${CHAT_START}), '[]') AS chat,
         b.note, b.claimed_back_at IS NOT NULL AS "saysReturned", b.place,
         CASE WHEN b.confirmed_at IS NOT NULL OR i.owner_id = $1 THEN i.note ELSE '' END AS "itemNote",
         b.confirmed_at IS NOT NULL AS confirmed, b.answer_by AS "answerBy", b.status = 'held' AND (b.check_by IS NOT NULL OR b.unsure) AS "stillOk", b.unsure,
         b.status = 'held' AND b.handover_asked AS "handoverAsked", CASE WHEN i.owner_id = $1 THEN b.owner_gave ELSE b.borrower_got END AS "myHandover", COALESCE(b.owner_gave, false) AS "ownerGave",
         EXISTS (SELECT 1 FROM events WHERE booking_id = b.id AND what = 'still_meeting' AND actor_id = $1) AS "waitedMore",
         -- nobody learns who the other person is before the yes
         CASE WHEN b.confirmed_at IS NOT NULL THEN other.id END AS "personId", CASE WHEN b.confirmed_at IS NOT NULL THEN other.name END AS person,
         CASE WHEN b.confirmed_at IS NOT NULL THEN other.room END AS room
  FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id JOIN users owner ON owner.id = i.owner_id`;
const CURRENT = `b.status IN ('held', 'out', 'late', 'disputed') ORDER BY lower(b.during)`;

export async function home(pool, secret, user) {
  const [openRequests, areas, ask, incoming, borrowing, lending, plans, past] = await Promise.all([
    countOpenRequests(pool, user),
    pool.query('SELECT id, name FROM areas WHERE block_id = $1 ORDER BY length(name), name', [user.block_id]), // Block 2 before Block 14
    // My latest request. It stays for a while after it ends, so the screen can say what happened.
    pool.query(
      `SELECT a.id, a.status, a.round, a.minutes, a.next_round_at AS "nextRoundAt", t.name AS item, a.type_id AS "typeId", t.consumable, a.model, a.note, a.place,
              a.quiet_since IS NOT NULL AS quiet, a.still_asked AS "stillAsked", (SELECT name FROM areas WHERE id = a.area_id) AS area,
              (SELECT count(*)::int FROM pings WHERE ask_id = a.id) AS asked,
              COALESCE((SELECT json_agg(json_build_object('helperId', u.id, 'person', u.name, 'place', COALESCE(p.place, a.place)) ORDER BY p.offer_at)
                FROM pings p JOIN users u ON u.id = p.user_id WHERE p.ask_id = a.id AND p.status = 'offered' AND NOT u.blocked AND u.id NOT IN (${NEVER_WITH('$1')})), '[]') AS offers
       FROM asks a JOIN item_types t ON t.id = a.type_id
       WHERE a.asker_id = $1 AND (a.status = 'open' OR greatest(a.created_at, a.quiet_until) > now() - interval '12 hours') ORDER BY a.id DESC LIMIT 1`, [user.id]),
    // Requests waiting for my answer. They show no name, so nobody can use a listed item to learn who is where.
    pool.query(
      `SELECT a.id, a.minutes, t.name AS item, t.discreet, t.consumable, t.consumable OR ${WOULD_KEEP('$1')} AS keep, a.model, a.note, a.place, a.quiet_since IS NOT NULL AS quiet, p.reason, p.sent_at AS "sentAt"
       FROM pings p JOIN asks a ON a.id = p.ask_id JOIN item_types t ON t.id = a.type_id
       WHERE p.user_id = $1 AND p.status = 'waiting' AND a.status = 'open' AND a.asker_id NOT IN (${NEVER_WITH('$1')}) ORDER BY p.sent_at`, [user.id]),
    pool.query(`${BOOKINGS} JOIN users other ON other.id = i.owner_id WHERE b.borrower_id = $1 AND ${CURRENT}`, [user.id]),
    pool.query(`${BOOKINGS} JOIN users other ON other.id = b.borrower_id WHERE i.owner_id = $1
      AND NOT EXISTS (SELECT 1 FROM refusals WHERE booking_id = b.id AND owner_id = $1) AND ${CURRENT}`, [user.id]),
    // Plans that wait for my yes or no, as the borrower or as the new owner. No names, because nobody said yes yet.
    pool.query(
      `SELECT p.id AS "planId", m.booking_id AS "bookingId", p.answer_by AS "answerBy", t.name AS item, i.model, i.note AS "itemNote", b.note, b.place,
              CASE WHEN b.borrower_id = $1 THEN 'borrower' ELSE 'owner' END AS role, p.booking_id <> b.id AS "toHelpSomeone",
              lower(b.during) AS starts, upper(b.during) AS ends
       FROM plans p JOIN plan_moves m ON m.plan_id = p.id JOIN bookings b ON b.id = m.booking_id JOIN items i ON i.id = m.to_item_id
       JOIN item_types t ON t.id = i.type_id
       WHERE p.status = 'asking' AND p.answer_by > now()
         AND ((b.borrower_id = $1 AND m.borrower_yes IS NULL) OR (i.owner_id = $1 AND m.owner_yes IS NULL)) ORDER BY p.id, m.booking_id`, [user.id]),
    pool.query(
      `SELECT b.id, b.status, t.name AS item, t.consumable OR i.giveaway AS keep, i.owner_id = $1 AS lent, other.id AS "personId", other.name AS person,
              lower(b.during) AS starts, upper(b.during) AS ends
       FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
       JOIN users other ON other.id = CASE WHEN i.owner_id = $1 THEN b.borrower_id ELSE i.owner_id END
       WHERE $1 IN (b.borrower_id, i.owner_id) AND b.status IN ('returned', 'lost') ORDER BY b.id DESC LIMIT 10`, [user.id]),
  ]);

  const clean = ({ owner_id, borrower_id, ...booking }) => booking;
  return {
    now: new Date(),
    me: { id: user.id, name: user.name, room: user.room, spots: user.spots, areaId: user.area_id, role: user.role, quiet: user.quiet,
      awayUntil: user.away_until > new Date() ? user.away_until : null, discreetHelper: user.discreet_helper, blocked: user.blocked },
    openRequests, // how many. The page itself asks for the list
    areas: areas.rows, // where people live
    ask: ask.rows[0] ?? null,
    incoming: incoming.rows,
    plans: plans.rows,
    // Only the borrower ever receives the pickup code.
    borrowing: borrowing.rows.map((b) => ({ ...clean(b), code: b.status === 'held' && b.confirmed && b.started && !b.looking ? codeFor(secret, b.id) : null })),
    lending: lending.rows.map(clean),
    past: past.rows,
    admin: user.role === 'admin' ? await adminWork(pool, user.block_id) : null,
  };
}
