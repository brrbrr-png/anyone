// Moves things along when nobody taps anything. Every deadline is stored in the database,
// so nothing is lost if the server restarts.
import { endOffers, nextRound, OFFERS_TO_END } from './asks.js';
import { askStillOk, closeClaim, markLate, markUnsure, ownerAway, releaseMissed, remind, remindStart, requestUnanswered, rescue } from './bookings.js';
import { transaction } from './db.js';
import { OWNER_OUT, UNIT_GONE, UNIT_LOST } from './planner.js';
import { closePlan, PLANS_TO_CLOSE, repairDue } from './plans.js';
import { CHECK_HOURS, CLAIM_HOURS, REMIND_MINUTES, START_REMIND_MINUTES } from './rules.js';

const OWNER_AWAY = `EXISTS (SELECT 1 FROM items i JOIN users u ON u.id = i.owner_id WHERE i.id = b.item_id AND u.away_until > lower(b.during))`;
// A yes that is older than this at the start needs a second look.
const OLD_YES_HOURS = 2 * CHECK_HOURS;

// The order matters: first we find out which bookings lost their unit, then the planner asks people about other
// units, and only if that didn't work by the start time (or by the end of the pickup time, for an item that just became late) is the borrower rescued with a new search.
const JOBS = [
  { name: 'late', run: markLate,
    due: `SELECT id FROM bookings WHERE status = 'out' AND upper(during) < now()` },
  { name: 'away', run: ownerAway,
    due: `SELECT id FROM bookings b WHERE status = 'held' AND ask_id IS NULL AND lower(during) > now() AND ${OWNER_AWAY} AND NOT ${OWNER_OUT}` },
  { name: 'unanswered', run: requestUnanswered,
    due: `SELECT id FROM bookings b WHERE status = 'held' AND confirmed_at IS NULL AND answer_by <= now() AND NOT ${OWNER_OUT}` },
  { name: 'unsure', run: markUnsure,
    due: `SELECT id FROM bookings WHERE status = 'held' AND check_by <= now()` },
  { name: 'checks', run: askStillOk,
    due: `SELECT id FROM bookings b WHERE status = 'held' AND ask_id IS NULL AND check_by IS NULL AND NOT unsure
            AND lower(during) > now() AND lower(during) <= now() + interval '${CHECK_HOURS} hours'
            AND confirmed_at < lower(during) - interval '${OLD_YES_HOURS} hours' AND NOT ${UNIT_LOST}` },
  { name: 'closed', run: closePlan, due: PLANS_TO_CLOSE },
  { name: 'rescued', run: rescue,
    due: `SELECT id FROM bookings b WHERE status = 'held' AND ${UNIT_GONE}` },
  { name: 'missed', run: releaseMissed,
    due: `SELECT id FROM bookings WHERE status = 'held' AND collect_by < now()` },
  { name: 'claims', run: closeClaim,
    due: `SELECT id FROM bookings WHERE status IN ('out', 'late') AND claimed_back_at < now() - interval '${CLAIM_HOURS} hours'` },
  { name: 'starting', run: remindStart,
    due: `SELECT id FROM bookings b WHERE status = 'held' AND ask_id IS NULL AND confirmed_at IS NOT NULL AND NOT start_reminded AND lower(during) > now()
            AND lower(during) <= now() + interval '${START_REMIND_MINUTES} minutes' AND NOT ${UNIT_LOST}` },
  { name: 'reminders', run: remind,
    due: `SELECT id FROM bookings WHERE status = 'out' AND NOT reminded AND claimed_back_at IS NULL AND upper(during) < now() + interval '${REMIND_MINUTES} minutes'` },
  { name: 'offers', run: endOffers, due: OFFERS_TO_END },
  { name: 'rounds', run: nextRound,
    due: `SELECT id FROM asks WHERE status = 'open' AND next_round_at <= now()` },
];

// Handles everything that is due, one row at a time. SKIP LOCKED leaves rows that someone is
// using right now, so several servers could do this together without repeating work.
export async function tick(pool, onError = console.error) {
  const done = {};
  for (const job of JOBS) {
    if (job.name === 'rescued') done.plans = await repairDue(pool, onError);
    done[job.name] = 0;
    const broken = []; // rows that went wrong. We leave them for the next pass, so they can't hold up the rest.
    for (;;) {
      let id;
      try {
        await transaction(pool, async (db) => {
          ({ rows: [{ id } = {}] } = await db.query(`${job.due} AND id <> ALL($1::int[]) LIMIT 1 FOR UPDATE SKIP LOCKED`, [broken]));
          if (id) await job.run(db, id);
        });
        if (!id) break;
        done[job.name]++;
      } catch (error) {
        onError(error);
        if (!id) break; // the search itself failed, for example because the database is away
        broken.push(id);
      }
    }
  }
  return done;
}

// Runs a job again and again, never twice at once. Returns a function that stops it cleanly.
export function repeat(job, { every = 1000, onError = console.error } = {}) {
  let timer, running, stopped = false;
  const loop = async () => {
    running = job().catch(onError);
    await running;
    if (!stopped) timer = setTimeout(loop, every);
  };
  loop();
  return async function stop() {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
