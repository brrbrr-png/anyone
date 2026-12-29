// "Anyone have a calculator?" Asking a few people, then a few more, until someone says yes.
//
// Two people can tap Yes at the same moment. Every change locks the ask's row first
// (SELECT ... FOR UPDATE), so the second person waits and then sees that it's sorted.
import { logEvent, transaction } from './db.js';
import { addItem } from './items.js';
import { AGAIN_SECONDS, checkCanBorrow, COLLECT_SECONDS, DAILY_ASKS, fail, LATE_OFFER_HOURS, MAX_OFFERS, MAX_ROUNDS, NEAR_HOURS, NEVER_WITH, OFFER_SECONDS, QUIET_SECONDS, ROUND_SECONDS,
  STILL_SECONDS, SUITS } from './rules.js';
import { blockAverage, chooseHelpers, chooseNear, whyMe } from './who-to-ask.js';

// True when item "i" is here and free for that many minutes from now.
const freeFor = (minutes) => `i.active AND NOT EXISTS (
  SELECT 1 FROM bookings b WHERE b.item_id = i.id AND (b.status IN ('out', 'late', 'disputed')
    OR (b.status = 'held' AND b.during && tstzrange(now(), now() + make_interval(mins => ${minutes})))))`;
const FREE_NOW = freeFor('$2');

// True when item "i" can be the model that was asked for. Its owner sees the model, so an item without one also counts.
const rightModel = (model) => `(${model}::text IS NULL OR i.model = '' OR lower(i.model) = lower(${model}))`;

// Someone can have more than one: first the right model, then one that they want to give away.
const bestFirst = (model) => `COALESCE(lower(i.model) = lower(${model}), false) DESC, i.giveaway DESC, i.id LIMIT 1`;

// True when a yes from this owner to ask "a" gives away the item. It looks at the same item that acceptAsk takes.
export const WOULD_KEEP = (owner) => `COALESCE((SELECT i.giveaway FROM items i WHERE i.owner_id = ${owner} AND i.type_id = a.type_id
  AND ${rightModel('a.model')} AND ${freeFor('a.minutes')} ORDER BY ${bestFirst('a.model')}), false)`;

const AT_HOME = '(u.away_until IS NULL OR u.away_until <= now())';

// True when ask "a" ended without an item, not long ago, and the borrower has not asked for anything since then.
const OPEN_TO_OFFERS = `(a.status = 'expired' AND a.quiet_until > now() - interval '${LATE_OFFER_HOURS} hours'
  AND NOT EXISTS (SELECT 1 FROM asks newer WHERE newer.asker_id = a.asker_id AND newer.id > a.id))`;

export async function lockAsk(db, askId) {
  const { rows: [ask] } = await db.query(
    `SELECT a.*, u.block_id, u.gender, bl.speedup, bl.demo, t.name AS type, t.discreet, t.audience, COALESCE(a.quiet_until <= now(), false) AS quiet_over,
            ${OPEN_TO_OFFERS} AS "openToOffers",
            a.quiet_since IS NULL OR a.quiet_since > now() - make_interval(secs => ${COLLECT_SECONDS} / bl.speedup) AS fresh
     FROM asks a JOIN users u ON u.id = a.asker_id JOIN blocks bl ON bl.id = u.block_id JOIN item_types t ON t.id = a.type_id
     WHERE a.id = $1 FOR UPDATE OF a`, [askId]);
  return ask ?? fail('NOT_FOUND', 'This request does not exist.');
}

// ---------- Asking ----------

// details: { model, note, place, area }. All four are optional.
export function createAsk(pool, userId, { typeId, minutes, ...details }) {
  return transaction(pool, async (db) => {
    await checkCanBorrow(db, userId);
    const { rows: [busy] } = await db.query(
      `SELECT (SELECT count(*) FROM asks WHERE asker_id = $1 AND status = 'open')
            + (SELECT count(*) FROM bookings WHERE borrower_id = $1 AND status = 'held' AND ask_id IS NOT NULL) > 0 AS yes`, [userId]);
    if (busy.yes) fail('ONE_AT_A_TIME', 'Finish your current request before starting another.');
    return openAsk(db, userId, { typeId, minutes, ...details });
  });
}

// Also used when a late item leaves the next person with nothing. Returns null if they already have an open ask.
export async function openAsk(db, userId, { typeId, minutes, model = null, note = '', place = '', area = null, replaces = null }) {
  const { rows: [created] } = await db.query(
    `INSERT INTO asks (asker_id, type_id, minutes, model, note, place, replaces_booking, area_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (asker_id) WHERE status = 'open' DO NOTHING RETURNING id`, [userId, typeId, minutes, model, note, place, replaces, area]);
  if (!created) return null;
  await logEvent(db, { ask: created.id, actor: userId, what: 'asked' });
  return startRound(db, await lockAsk(db, created.id));
}

// True when person "u" lives at place $11, or asked, lent or borrowed there a short time ago. We know nothing better:
// a closed website can't tell where a phone is, and people don't update that by hand.
const placeIs = (place) => `lower(trim(split_part(${place}, ',', 1))) = $11`;
const WAS_NEAR = `($11 <> '' AND (EXISTS (SELECT 1 FROM areas h WHERE h.id = u.area_id AND lower(h.name) = $11)
  OR EXISTS (SELECT 1 FROM asks n WHERE n.asker_id = u.id AND n.created_at > now() - interval '${NEAR_HOURS} hours' AND ${placeIs('n.place')})
  OR EXISTS (SELECT 1 FROM events e JOIN bookings n ON n.id = e.booking_id JOIN items ni ON ni.id = n.item_id
     WHERE e.what IN ('out', 'returned') AND e.at > now() - interval '${NEAR_HOURS} hours' AND e.actor_id IS NOT NULL
       AND u.id IN (n.borrower_id, ni.owner_id) AND ${placeIs('n.place')})))`;

// Two steps. First the people who are probably near the meeting place, or often there. Then the rest of the campus, group after group.
// While a request is quiet, this only finds people who can help since then, for example someone who is back on campus.
async function startRound(db, ask) {
  if (!ask.quiet_since && ask.round >= MAX_ROUNDS) return goQuiet(db, ask, 'Nobody said yes');

  // One group is picked at a time per block, so two asks can't both use up someone's last ask of the day.
  await db.query('SELECT 1 FROM blocks WHERE id = $1 FOR NO KEY UPDATE', [ask.block_id]);
  const { rows: people } = await db.query(
    `SELECT u.id, mine.club, past.yes, past.asked, ${WAS_NEAR} AS near,
            $11 IN (SELECT lower(spot) FROM unnest(u.spots) spot) AS usual
     FROM users u
     JOIN LATERAL (SELECT i.club FROM items i WHERE i.owner_id = u.id AND i.type_id = $1 AND ${rightModel('$10')} AND ${FREE_NOW} LIMIT 1) mine ON true
     CROSS JOIN LATERAL (
       SELECT count(*) FILTER (WHERE status IN ('yes', 'too_late', 'refused'))::int AS yes,
              count(*) FILTER (WHERE status IN ('yes', 'too_late', 'refused', 'no', 'ignored'))::int AS asked,
              count(*) FILTER (WHERE NOT volunteer AND sent_at >= date_trunc('day', now(), 'Asia/Kolkata')) AS today
       FROM pings WHERE user_id = u.id) past
     WHERE u.block_id = $3 AND ($12::int IS NULL OR u.area_id = $12) AND u.id <> $4 AND NOT u.quiet AND NOT u.blocked AND ${AT_HOME} AND (u.discreet_helper OR NOT $5)
       AND (past.today < $6 OR $9) -- a judge may try the demo many times
       AND NOT EXISTS (SELECT 1 FROM pings WHERE ask_id = $7 AND user_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM refusals WHERE booking_id = $8 AND owner_id = u.id)
       AND ${SUITS('$13::text', 'u.gender', '$14::text')} AND u.id NOT IN (${NEVER_WITH('$4')})`,
    [ask.type_id, ask.minutes, ask.block_id, ask.asker_id, ask.discreet, DAILY_ASKS, ask.id, ask.replaces_booking, ask.demo, ask.model,
      ask.place.split(',')[0].trim().toLowerCase(), ask.area_id, ask.audience, ask.gender]);
  if (!people.length) return ask.quiet_since ? stayQuiet(db, ask) : goQuiet(db, ask, ask.round ? 'Nobody else to ask' : 'Nobody here has one free');

  const { rows: [block] } = await db.query(
    `SELECT count(*) FILTER (WHERE p.status IN ('yes', 'too_late', 'refused'))::int AS yes,
            count(*) FILTER (WHERE p.status IN ('yes', 'too_late', 'refused', 'no', 'ignored'))::int AS asked
     FROM pings p JOIN users u ON u.id = p.user_id WHERE u.block_id = $1`, [ask.block_id]);
  const average = blockAverage(block.yes, block.asked);
  const nearFirst = !ask.round && !ask.quiet_since && !ask.demo && people.some((p) => p.near || p.usual); // in the demo, every phone rings at once
  const { chosen, chance } = nearFirst ? chooseNear(people, average) : chooseHelpers(people, average, { askAll: ask.demo });
  for (const person of chosen)
    await db.query('INSERT INTO pings (ask_id, user_id, reason) VALUES ($1, $2, $3)',
      [ask.id, person.id, whyMe({ type: ask.type, ...person })]);

  await (ask.quiet_since ? stayQuiet(db, ask) : waitForAnswers(db, ask, ask.round + 1));
  await logEvent(db, { ask: ask.id, what: 'round', note: `Asked ${chosen.length} people` });
  return { id: ask.id, status: 'open', asked: chosen.map((p) => p.id), chance };
}

const waitForAnswers = (db, ask, round) => db.query(
  `UPDATE asks SET status = 'open', round = $2, next_round_at = now() + make_interval(secs => $3),
     quiet_since = NULL, quiet_until = NULL, still_asked = false WHERE id = $1`,
  [ask.id, round, ROUND_SECONDS / ask.speedup]);

// Nobody said yes yet. The request stays open, because someone may see it an hour later.
async function goQuiet(db, ask, note) {
  await db.query(
    `UPDATE asks SET status = 'open', quiet_since = now(), quiet_until = now() + make_interval(secs => $2), still_asked = false WHERE id = $1`,
    [ask.id, QUIET_SECONDS / ask.speedup]);
  await stayQuiet(db, ask);
  await logEvent(db, { ask: ask.id, what: 'quiet', note });
  return { id: ask.id, status: 'open', asked: [], note };
}

async function stayQuiet(db, ask) {
  await db.query('UPDATE asks SET next_round_at = least(quiet_until, now() + make_interval(secs => $2)) WHERE id = $1 AND NOT still_asked',
    [ask.id, AGAIN_SECONDS / ask.speedup]);
  return { id: ask.id, status: 'open', asked: [] };
}

// The borrower says that they still need it.
export function keepAsk(pool, { askId, userId }) {
  return transaction(pool, async (db) => {
    const ask = await lockAsk(db, askId);
    if (ask.asker_id !== userId) fail('NOT_YOURS', 'This is not your request.');
    if (ask.status !== 'open') fail('TOO_LATE', 'This request is already finished.');
    if (!ask.quiet_since) return;
    await db.query(
      `UPDATE asks SET still_asked = false, next_round_at = now(), quiet_until = now() + make_interval(secs => $2) WHERE id = $1`,
      [askId, QUIET_SECONDS / ask.speedup]);
    await logEvent(db, { ask: askId, actor: userId, what: 'kept' });
  });
}

// The borrower looked in one area only, and now wants to look in the full campus. This is a new search.
export function widenAsk(pool, { askId, userId }) {
  return transaction(pool, async (db) => {
    const ask = await lockAsk(db, askId);
    if (ask.asker_id !== userId) fail('NOT_YOURS', 'This is not your request.');
    if (ask.status !== 'open') fail('TOO_LATE', 'This request is already finished.');
    if (!ask.area_id) return;
    await db.query('UPDATE asks SET area_id = NULL, round = 0, quiet_since = NULL, quiet_until = NULL, still_asked = false WHERE id = $1', [askId]);
    await logEvent(db, { ask: askId, actor: userId, what: 'widened' });
    await startRound(db, await lockAsk(db, askId));
  });
}

async function expire(db, ask, note) {
  await finishAsk(db, ask, 'expired');
  await logEvent(db, { ask: ask.id, what: 'expired', note });
}

// Closes the ask and clears it from everyone's phone. Not answering counts against
// someone only if they had the full time to answer.
export async function finishAsk(db, ask, status) {
  await db.query('UPDATE asks SET status = $2, next_round_at = NULL WHERE id = $1', [ask.id, status]);
  await db.query(`UPDATE pings SET status = 'too_late', offer_at = now() WHERE ask_id = $1 AND status = 'offered'`, [ask.id]);
  const { rows } = await db.query(
    `UPDATE pings SET status = CASE WHEN sent_at <= now() - make_interval(secs => $2) THEN 'ignored' ELSE 'cleared' END
     WHERE ask_id = $1 AND status = 'waiting' RETURNING user_id`, [ask.id, ROUND_SECONDS / ask.speedup]);
  return rows.map((r) => r.user_id);
}

export function cancelAsk(pool, { askId, userId }) {
  return transaction(pool, async (db) => {
    const ask = await lockAsk(db, askId);
    if (ask.asker_id !== userId) fail('NOT_YOURS', 'This is not your request.');
    if (ask.status !== 'open') fail('TOO_LATE', 'This request is already finished.');
    const cleared = await finishAsk(db, ask, 'cancelled');
    await logEvent(db, { ask: askId, actor: userId, what: 'cancelled' });
    return { cleared };
  });
}

// ---------- Answering ----------

// The helper can suggest another meeting place with their yes.
// A yes during the search is a booking at once. A late yes is an offer: the borrower may have left, so we ask them first.
export function acceptAsk(pool, { askId, userId, place = null }) {
  return transaction(pool, async (db) => {
    const ask = await lockAsk(db, askId);
    const { rows: [asked] } = await db.query(
      'SELECT p.status, p.volunteer FROM pings p JOIN users u ON u.id = p.user_id WHERE p.ask_id = $1 AND p.user_id = $2 AND NOT u.blocked', [askId, userId]);
    if (!asked) await checkCanVolunteer(db, ask, userId);
    await checkMayMatch(db, ask, userId);

    // Returned rather than thrown, so their kind yes is still saved.
    if (ask.status !== 'open' && !ask.openToOffers) {
      await db.query(`UPDATE pings SET status = 'too_late' WHERE ask_id = $1 AND user_id = $2 AND status IN ('cleared', 'ignored')`,
        [askId, userId]);
      return { accepted: false, reason: ask.status };
    }

    if (asked?.status === 'offered') return { accepted: false, offered: true };
    if (asked?.status === 'refused') fail('TOO_LATE', 'They already answered your offer. Thank you for helping.');

    if (!asked) await volunteer(db, ask, userId);
    else if (ask.status === 'open' && ask.fresh && !asked.volunteer) {
      const { bookingId, cleared } = await bookFrom(db, ask, userId, place);
      await logEvent(db, { ask: askId, booking: bookingId, actor: userId, what: 'accepted' });
      return { accepted: true, bookingId, cleared };
    }
    if (!await freeItem(db, ask, userId)) fail('ITEM_BUSY', 'Your item is already promised to someone else.');
    await db.query(`UPDATE pings SET status = 'offered', offer_at = now(), place = $3 WHERE ask_id = $1 AND user_id = $2`,
      [askId, userId, place]);
    await logEvent(db, { ask: askId, actor: userId, what: 'offered' });
    return { accepted: false, offered: true };
  });
}

// One of them reported the other. The answer does not say so.
const checkMayMatch = async (db, ask, helperId) => (await db.query(`SELECT 1 WHERE $1::int IN (${NEVER_WITH('$2::int')})`, [helperId, ask.asker_id])).rowCount
  && fail('TOO_LATE', 'This request is already finished.');

const freeItem = async (db, ask, ownerId) => (await db.query(
  `SELECT i.id FROM items i WHERE i.owner_id = $1 AND i.type_id = $3 AND ${rightModel('$4')} AND ${FREE_NOW}
   ORDER BY ${bestFirst('$4')}`, [ownerId, ask.minutes, ask.type_id, ask.model])).rows[0];

// Turns a yes into a booking, and closes the ask. The database refuses it if the item was promised a moment ago.
async function bookFrom(db, ask, ownerId, place) {
  const item = await freeItem(db, ask, ownerId);
  if (!item) fail('ITEM_BUSY', 'This item is already promised to someone else.');
  const { rows: [booking] } = await db.query(
    `INSERT INTO bookings (item_id, borrower_id, ask_id, during, collect_by, note, place)
     VALUES ($1, $2, $3, tstzrange(now(), now() + make_interval(mins => $4)), now() + make_interval(secs => $5), $6, $7) RETURNING id`,
    [item.id, ask.asker_id, ask.id, ask.minutes, COLLECT_SECONDS / ask.speedup, ask.note, place ?? ask.place]).catch(itemWasTaken);
  await db.query(`UPDATE pings SET status = 'yes' WHERE ask_id = $1 AND user_id = $2`, [ask.id, ownerId]);
  return { bookingId: booking.id, cleared: await finishAsk(db, ask, 'matched') };
}

// ---------- Open requests ----------

// Everyone on the campus can see what people need now, so someone can help whom we did not ask. No alert goes out
// for this. Private items never show, and there are no names.
const ON_THE_BOARD = `a.status = 'open' AND NOT t.discreet AND asker.block_id = $1 AND a.asker_id <> $2
  AND (a.area_id IS NULL OR a.area_id = (SELECT area_id FROM users WHERE id = $2))
  AND ${SUITS('t.audience', '(SELECT gender FROM users WHERE id = $2)', 'asker.gender')}
  AND NOT EXISTS (SELECT 1 FROM pings WHERE ask_id = a.id AND user_id = $2 AND status = 'refused')
  AND a.asker_id NOT IN (${NEVER_WITH('$2')})`;
const BOARD = `asks a JOIN item_types t ON t.id = a.type_id JOIN users asker ON asker.id = a.asker_id WHERE ${ON_THE_BOARD}`;

export const openRequests = async (pool, user) => (await pool.query(
  `SELECT a.id, a.minutes, t.name AS item, t.consumable, a.model, a.note, a.place, a.created_at AS "askedAt",
          (SELECT status FROM pings WHERE ask_id = a.id AND user_id = $2) AS mine
   FROM ${BOARD} ORDER BY a.id DESC LIMIT 50`, [user.block_id, user.id])).rows;

export const countOpenRequests = async (pool, user) =>
  (await pool.query(`SELECT count(*)::int AS n FROM ${BOARD}`, [user.block_id, user.id])).rows[0].n;

async function checkCanVolunteer(db, ask, userId) {
  const { rowCount } = await db.query(`SELECT 1 FROM users WHERE id = $1 AND block_id = $2 AND NOT blocked AND ($3::int IS NULL OR area_id = $3)
    AND ${SUITS('$4::text', 'gender', '$5::text')}`, [userId, ask.block_id, ask.area_id, ask.audience, ask.gender]);
  if (!rowCount || ask.discreet || ask.asker_id === userId) fail('NOT_ASKED', 'You were not asked about this one.');
}

// Someone we did not ask says "I have this". It is always an offer, so the borrower decides. If the item is not on
// their list yet, we add it, because a loan needs an item, and the next request can then find them.
async function volunteer(db, ask, userId) {
  if (ask.status !== 'open') fail('TOO_LATE', 'This request is already finished.');
  const { rows: [{ offers }] } = await db.query(
    `SELECT count(*)::int AS offers FROM pings WHERE user_id = $1 AND volunteer AND status = 'offered'`, [userId]);
  if (offers >= MAX_OFFERS) fail('TOO_MANY', `You already have ${MAX_OFFERS} open offers. Please wait for an answer first.`);
  const { rowCount: listed } = await db.query(
    `SELECT 1 FROM items i WHERE i.owner_id = $1 AND i.type_id = $2 AND i.active AND ${rightModel('$3')} LIMIT 1`, [userId, ask.type_id, ask.model]);
  if (!listed) await addItem(db, userId, { typeId: ask.type_id, model: ask.model ?? '', bookable: false });
  await db.query(`INSERT INTO pings (ask_id, user_id, reason, volunteer) VALUES ($1, $2, 'You saw it in the open requests.', true)`, [ask.id, userId]);
}

// ---------- A late yes ----------

// The borrower answers an offer. Only now is the item promised, so an offer never keeps it from someone else.
export function answerOffer(pool, { askId, userId, helperId, yes }) {
  return transaction(pool, async (db) => {
    if (yes) await checkCanBorrow(db, userId);
    const ask = await lockAsk(db, askId);
    if (ask.asker_id !== userId) fail('NOT_YOURS', 'This is not your request.');
    const { rows: [offer] } = await db.query(
      `SELECT p.place FROM pings p JOIN users u ON u.id = p.user_id
       WHERE p.ask_id = $1 AND p.user_id = $2 AND p.status = 'offered' AND NOT u.blocked`, [askId, helperId]);
    if (!offer || (ask.status !== 'open' && !ask.openToOffers)) fail('TOO_LATE', 'This offer has ended.');
    if (!yes) return endOffer(db, askId, helperId, 'offer_refused', 'refused');
    await checkMayMatch(db, ask, helperId);
    const { bookingId } = await bookFrom(db, ask, helperId, offer.place);
    await logEvent(db, { ask: askId, booking: bookingId, actor: userId, what: 'offer_taken' });
    return { bookingId };
  });
}

// Their yes still counts as a yes, so they are asked early the next time.
async function endOffer(db, askId, helperId, what, status = 'too_late') {
  await db.query('UPDATE pings SET status = $3, offer_at = now() WHERE ask_id = $1 AND user_id = $2', [askId, helperId, status]);
  await logEvent(db, { ask: askId, what });
}

// Called by the worker for an ask with an offer that the borrower did not answer in time.
export const OFFERS_TO_END = `SELECT id FROM asks a WHERE EXISTS (SELECT 1 FROM pings p JOIN users u ON u.id = p.user_id JOIN blocks bl ON bl.id = u.block_id
  WHERE p.ask_id = a.id AND p.status = 'offered' AND p.offer_at <= now() - make_interval(secs => ${OFFER_SECONDS} / bl.speedup))`;
export async function endOffers(db, askId) {
  const ask = await lockAsk(db, askId);
  const { rows } = await db.query(`SELECT user_id FROM pings WHERE ask_id = $1 AND status = 'offered'
    AND offer_at <= now() - make_interval(secs => $2)`, [askId, OFFER_SECONDS / ask.speedup]);
  for (const { user_id: helperId } of rows) await endOffer(db, askId, helperId, 'offer_ended');
}

// One request, for someone who was asked, or who saw it in the open requests. Once it is closed, other people only
// learn that it is closed.
export async function seeAsk(pool, { askId, userId }) {
  const { rows: [ask] } = await pool.query(
    `SELECT a.id, a.status, t.name AS item, t.consumable, a.model, a.minutes, a.note, a.place, p.status AS mine, COALESCE(p.reason, '') AS reason,
            p.user_id IS NOT NULL AND NOT p.volunteer AS asked, a.created_at AS "sentAt", a.quiet_since IS NOT NULL AS quiet,
            EXISTS (SELECT 1 FROM items i WHERE i.owner_id = $2 AND i.type_id = a.type_id AND i.active AND ${rightModel('a.model')}) AS listed,
            ${OPEN_TO_OFFERS} AS "openToOffers", t.consumable OR ${WOULD_KEEP('$2')} AS keep
     FROM asks a JOIN item_types t ON t.id = a.type_id JOIN users asker ON asker.id = a.asker_id JOIN users me ON me.id = $2
     LEFT JOIN pings p ON p.ask_id = a.id AND p.user_id = $2
     WHERE a.id = $1 AND (p.user_id IS NOT NULL OR (NOT t.discreet AND asker.block_id = me.block_id AND a.asker_id <> $2 AND ${SUITS('t.audience', 'me.gender', 'asker.gender')}
       AND (a.area_id IS NULL OR a.area_id = me.area_id))) AND a.asker_id NOT IN (${NEVER_WITH('$2')})`, [askId, userId]);
  if (!ask) fail('NOT_ASKED', 'You were not asked about this one.');
  return ask.mine || ask.status === 'open' ? ask : { id: ask.id, status: ask.status };
}

export function declineAsk(pool, { askId, userId }) {
  return transaction(pool, async (db) => {
    const ask = await lockAsk(db, askId);
    await checkWasAsked(db, askId, userId);
    if (ask.status !== 'open') return;
    await db.query(`UPDATE pings SET status = 'no' WHERE ask_id = $1 AND user_id = $2`, [askId, userId]);
    // If everyone has said no, there's no reason to wait for the timer.
    const { rowCount: waiting } = await db.query(`SELECT 1 FROM pings WHERE ask_id = $1 AND status = 'waiting' LIMIT 1`, [askId]);
    if (!waiting && !ask.still_asked) await startRound(db, ask);
  });
}

async function checkWasAsked(db, askId, userId) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM pings p JOIN users u ON u.id = p.user_id WHERE p.ask_id = $1 AND p.user_id = $2 AND NOT u.blocked`, [askId, userId]);
  if (!rowCount) fail('NOT_ASKED', 'You were not asked about this one.');
}

// 23P01 is PostgreSQL's code for breaking the "no overlapping bookings" rule.
function itemWasTaken(error) {
  if (error.code === '23P01') fail('ITEM_BUSY', 'Your item was promised to someone else a moment ago.');
  throw error;
}

// ---------- Trying again ----------

// The helper fell through, so go back to the people who were willing, or ask new ones.
// Without a helperId nobody is to blame, for example when nobody recorded the pickup.
export async function reopenAsk(db, askId, helperId) {
  const ask = await lockAsk(db, askId);
  const { rowCount: hasAnother } = await db.query(
    `SELECT 1 FROM asks WHERE asker_id = $1 AND status = 'open'`, [ask.asker_id]);
  if (ask.status !== 'matched' || hasAnother) return;
  if (helperId) await db.query(`UPDATE pings SET status = 'ignored' WHERE ask_id = $1 AND user_id = $2`, [askId, helperId]);
  const { rowCount: willing } = await db.query(
    `UPDATE pings p SET status = 'waiting', sent_at = now() FROM users u
     WHERE p.ask_id = $1 AND u.id = p.user_id AND NOT u.quiet AND NOT u.blocked AND ${AT_HOME} AND p.status IN ('cleared', 'too_late')
       AND u.id NOT IN (${NEVER_WITH('$2::int')})`, [askId, ask.asker_id]);
  await logEvent(db, { ask: askId, what: 'reopened' });
  if (!willing) return void await startRound(db, { ...ask, quiet_since: null });
  await waitForAnswers(db, ask, ask.round);
  await logEvent(db, { ask: askId, what: 'asked_again', note: `Asked ${willing} people again` });
}

// Called by the worker when a group's time is up.
export async function nextRound(db, askId) {
  const ask = await lockAsk(db, askId);
  if (ask.status !== 'open') return; // someone may have accepted while we waited for the lock
  if (!ask.quiet_since || (!ask.still_asked && !ask.quiet_over)) return void await startRound(db, ask);

  // It has waited for a long time, so we ask the borrower before we end it.
  const { rowCount: offers } = await db.query(`SELECT 1 FROM pings WHERE ask_id = $1 AND status = 'offered' LIMIT 1`, [askId]);
  if (ask.still_asked && !offers) return void await expire(db, ask, 'The borrower did not say that they still need it');
  await db.query('UPDATE asks SET still_asked = true, next_round_at = now() + make_interval(secs => $2) WHERE id = $1', [askId, STILL_SECONDS / ask.speedup]);
  if (!ask.still_asked) await logEvent(db, { ask: askId, what: 'still_need' });
}
