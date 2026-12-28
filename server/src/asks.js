// "Anyone have a calculator?" Asking a few people, then a few more, until someone says yes.
//
// Two people can tap Yes at the same moment. Every change locks the ask's row first
// (SELECT ... FOR UPDATE), so the second person waits and then sees that it's sorted.
import { logEvent, transaction } from './db.js';
import { checkCanBorrow, COLLECT_SECONDS, DAILY_ASKS, fail, MAX_ROUNDS, ROUND_SECONDS } from './rules.js';
import { blockAverage, chooseHelpers, whyMe } from './who-to-ask.js';

// True when item "i" is here and free for the next $2 minutes.
const FREE_NOW = `i.active AND NOT EXISTS (
  SELECT 1 FROM bookings b WHERE b.item_id = i.id AND (b.status IN ('out', 'late', 'disputed')
    OR (b.status = 'held' AND b.during && tstzrange(now(), now() + make_interval(mins => $2)))))`;

// True when item "i" can be the model that was asked for. Its owner sees the model, so an item without one also counts.
const rightModel = (model) => `(${model}::text IS NULL OR i.model = '' OR lower(i.model) = lower(${model}))`;

const AT_HOME = '(u.away_until IS NULL OR u.away_until <= now())';

export async function lockAsk(db, askId) {
  const { rows: [ask] } = await db.query(
    `SELECT a.*, u.block_id, bl.speedup, bl.demo, t.name AS type, t.discreet
     FROM asks a JOIN users u ON u.id = a.asker_id JOIN blocks bl ON bl.id = u.block_id JOIN item_types t ON t.id = a.type_id
     WHERE a.id = $1 FOR UPDATE OF a`, [askId]);
  return ask ?? fail('NOT_FOUND', 'This request does not exist.');
}

// ---------- Asking ----------

// details: { model, note, place }. All three are optional.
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
export async function openAsk(db, userId, { typeId, minutes, model = null, note = '', place = '', replaces = null }) {
  const { rows: [created] } = await db.query(
    `INSERT INTO asks (asker_id, type_id, minutes, model, note, place, replaces_booking) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (asker_id) WHERE status = 'open' DO NOTHING RETURNING id`, [userId, typeId, minutes, model, note, place, replaces]);
  if (!created) return null;
  await logEvent(db, { ask: created.id, actor: userId, what: 'asked' });
  return startRound(db, await lockAsk(db, created.id));
}

async function startRound(db, ask) {
  if (ask.round >= MAX_ROUNDS) return expire(db, ask, 'Nobody said yes');

  // One group is picked at a time per block, so two asks can't both use up someone's last ask of the day.
  await db.query('SELECT 1 FROM blocks WHERE id = $1 FOR NO KEY UPDATE', [ask.block_id]);
  const { rows: people } = await db.query(
    `SELECT u.id, mine.club, past.yes, past.asked
     FROM users u
     JOIN LATERAL (SELECT i.club FROM items i WHERE i.owner_id = u.id AND i.type_id = $1 AND ${rightModel('$10')} AND ${FREE_NOW} LIMIT 1) mine ON true
     CROSS JOIN LATERAL (
       SELECT count(*) FILTER (WHERE status IN ('yes', 'too_late'))::int AS yes,
              count(*) FILTER (WHERE status IN ('yes', 'too_late', 'no', 'ignored'))::int AS asked,
              count(*) FILTER (WHERE sent_at >= date_trunc('day', now(), 'Asia/Kolkata')) AS today
       FROM pings WHERE user_id = u.id) past
     WHERE u.block_id = $3 AND u.id <> $4 AND NOT u.quiet AND NOT u.blocked AND ${AT_HOME} AND (u.discreet_helper OR NOT $5)
       AND (past.today < $6 OR $9) -- a judge may try the demo many times
       AND NOT EXISTS (SELECT 1 FROM pings WHERE ask_id = $7 AND user_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM refusals WHERE booking_id = $8 AND owner_id = u.id)`,
    [ask.type_id, ask.minutes, ask.block_id, ask.asker_id, ask.discreet, DAILY_ASKS, ask.id, ask.replaces_booking, ask.demo, ask.model]);
  if (!people.length) return expire(db, ask, ask.round ? 'Nobody else to ask' : 'Nobody here has one free');

  const { rows: [block] } = await db.query(
    `SELECT count(*) FILTER (WHERE p.status IN ('yes', 'too_late'))::int AS yes,
            count(*) FILTER (WHERE p.status IN ('yes', 'too_late', 'no', 'ignored'))::int AS asked
     FROM pings p JOIN users u ON u.id = p.user_id WHERE u.block_id = $1`, [ask.block_id]);
  const { chosen, chance } = chooseHelpers(people, blockAverage(block.yes, block.asked), ask.demo);
  for (const person of chosen)
    await db.query('INSERT INTO pings (ask_id, user_id, reason) VALUES ($1, $2, $3)',
      [ask.id, person.id, whyMe({ type: ask.type, ...person })]);

  await waitForAnswers(db, ask, ask.round + 1);
  await logEvent(db, { ask: ask.id, what: 'round', note: `Asked ${chosen.length} people` });
  return { id: ask.id, status: 'open', asked: chosen.map((p) => p.id), chance };
}

const waitForAnswers = (db, ask, round) => db.query(
  `UPDATE asks SET status = 'open', round = $2, next_round_at = now() + make_interval(secs => $3) WHERE id = $1`,
  [ask.id, round, ROUND_SECONDS / ask.speedup]);

async function expire(db, ask, note) {
  await finishAsk(db, ask, 'expired');
  await logEvent(db, { ask: ask.id, what: 'expired', note });
  return { id: ask.id, status: 'expired', asked: [], note };
}

// Closes the ask and clears it from everyone's phone. Not answering counts against
// someone only if they had the full time to answer.
export async function finishAsk(db, ask, status) {
  await db.query('UPDATE asks SET status = $2, next_round_at = NULL WHERE id = $1', [ask.id, status]);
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
export function acceptAsk(pool, { askId, userId, place }) {
  return transaction(pool, async (db) => {
    const ask = await lockAsk(db, askId);
    await checkWasAsked(db, askId, userId);

    // Someone was faster. Returned rather than thrown, so their kind yes is still saved.
    if (ask.status !== 'open') {
      await db.query(`UPDATE pings SET status = 'too_late' WHERE ask_id = $1 AND user_id = $2 AND status IN ('cleared', 'ignored')`,
        [askId, userId]);
      return { accepted: false, message: 'Sorted, thanks anyway!' };
    }

    const { rows: [item] } = await db.query(
      `SELECT i.id FROM items i WHERE i.owner_id = $1 AND i.type_id = $3 AND ${rightModel('$4')} AND ${FREE_NOW}
       ORDER BY COALESCE(lower(i.model) = lower($4), false) DESC, i.id LIMIT 1`, [userId, ask.minutes, ask.type_id, ask.model]);
    if (!item) fail('ITEM_BUSY', 'Your item is already promised to someone else.');
    const { rows: [booking] } = await db.query(
      `INSERT INTO bookings (item_id, borrower_id, ask_id, during, collect_by, note, place)
       VALUES ($1, $2, $3, tstzrange(now(), now() + make_interval(mins => $4)), now() + make_interval(secs => $5), $6, $7) RETURNING id`,
      [item.id, ask.asker_id, askId, ask.minutes, COLLECT_SECONDS / ask.speedup, ask.note, place ?? ask.place]).catch(itemWasTaken);

    await db.query(`UPDATE pings SET status = 'yes' WHERE ask_id = $1 AND user_id = $2`, [askId, userId]);
    const cleared = await finishAsk(db, ask, 'matched');
    await logEvent(db, { ask: askId, booking: booking.id, actor: userId, what: 'accepted' });
    return { accepted: true, bookingId: booking.id, cleared };
  });
}

export function declineAsk(pool, { askId, userId }) {
  return transaction(pool, async (db) => {
    const ask = await lockAsk(db, askId);
    await checkWasAsked(db, askId, userId);
    if (ask.status !== 'open') return;
    await db.query(`UPDATE pings SET status = 'no' WHERE ask_id = $1 AND user_id = $2`, [askId, userId]);
    // If everyone has said no, there's no reason to wait for the timer.
    const { rowCount: waiting } = await db.query(`SELECT 1 FROM pings WHERE ask_id = $1 AND status = 'waiting' LIMIT 1`, [askId]);
    if (!waiting) await startRound(db, ask);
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
     WHERE p.ask_id = $1 AND u.id = p.user_id AND NOT u.quiet AND NOT u.blocked AND ${AT_HOME} AND p.status IN ('cleared', 'too_late')`, [askId]);
  await logEvent(db, { ask: askId, what: 'reopened' });
  if (!willing) return void await startRound(db, ask);
  await waitForAnswers(db, ask, ask.round);
  await logEvent(db, { ask: askId, what: 'asked_again', note: `Asked ${willing} people again` });
}

// Called by the worker when a group's time is up.
export async function nextRound(db, askId) {
  const ask = await lockAsk(db, askId);
  if (ask.status === 'open') await startRound(db, ask); // someone may have accepted while we waited for the lock
}
