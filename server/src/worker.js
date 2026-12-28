// Moves things along when nobody taps anything. Every deadline is stored in the database,
// so nothing is lost if the server restarts.
import { nextRound } from './asks.js';
import { markLate, releaseMissed, remind, rescue } from './bookings.js';
import { transaction } from './db.js';
import { REMIND_MINUTES } from './rules.js';

// The order matters: a late item is found first, so the next person is rescued instead of just losing the booking.
const JOBS = [
  { name: 'late', run: markLate,
    due: `SELECT id FROM bookings WHERE status = 'out' AND upper(during) < now()` },
  { name: 'rescued', run: rescue,
    due: `SELECT id FROM bookings b WHERE status = 'held' AND lower(during) <= now() AND EXISTS (
            SELECT 1 FROM bookings o WHERE o.item_id = b.item_id AND o.id <> b.id AND o.status IN ('late', 'disputed'))` },
  { name: 'missed', run: releaseMissed,
    due: `SELECT id FROM bookings WHERE status = 'held' AND collect_by < now()` },
  { name: 'reminders', run: remind,
    due: `SELECT id FROM bookings WHERE status = 'out' AND NOT reminded AND upper(during) < now() + interval '${REMIND_MINUTES} minutes'` },
  { name: 'rounds', run: nextRound,
    due: `SELECT id FROM asks WHERE status = 'open' AND next_round_at <= now()` },
];

// Handles everything that is due, one row at a time. SKIP LOCKED leaves rows that someone is
// using right now, so several servers could do this together without repeating work.
export async function tick(pool, onError = console.error) {
  const done = {};
  for (const job of JOBS) {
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
