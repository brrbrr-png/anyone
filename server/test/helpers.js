// Shared by the test files. Run them with "npm test", which starts the database first.
import { randomBytes } from 'node:crypto';
import { confirmBooking } from '../src/bookings.js';
import { applySchema, createPool } from '../src/db.js';
import { answerPlan } from '../src/plans.js';
import { tick } from '../src/worker.js';

const CONNECTIONS = 22; // 20 people at once, plus two for the test itself

// Gives one test file its own empty database.
export async function startDatabase() {
  const server = process.env.TEST_DATABASE_URL;
  if (!server) throw new Error('Run the tests with "npm test"');
  const name = `test_${randomBytes(6).toString('hex')}`;
  const setup = createPool(server, { max: 1 });
  await setup.query(`CREATE DATABASE ${name}`);
  await setup.end();

  const url = new URL(server);
  url.pathname = `/${name}`;
  const pool = createPool(url.href, { max: CONNECTIONS, idleTimeoutMillis: 0 });
  await applySchema(pool);
  // Open every connection now. Otherwise the slow first connect would spread out the "same moment" tests.
  const connections = await Promise.all(Array.from({ length: CONNECTIONS }, () => pool.connect()));
  connections.forEach((c) => c.release());
  return { pool, stop: () => pool.end() };
}

let count = 0;

// A small empty block with exactly the people and items a test needs.
export async function makeBlock(pool, { helpers = 1, speedup = 1 } = {}) {
  const tag = ++count;
  const one = async (sql, values) => (await pool.query(sql, values)).rows[0];
  const block = await one('INSERT INTO blocks (name, speedup) VALUES ($1, $2) RETURNING *', [`Block ${tag}`, speedup]);
  const type = await one('INSERT INTO item_types (name) VALUES ($1) RETURNING *', [`Calculator ${tag}`]);
  const addUser = (name, role = 'student') => one(
    'INSERT INTO users (block_id, email, name, role) VALUES ($1, $2, $3, $4) RETURNING *', [block.id, `${name}.${tag}@example.edu`, name, role]);
  const addItem = (owner, options = {}) => one(
    'INSERT INTO items (type_id, owner_id, bookable, model, club) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [options.typeId ?? type.id, owner.id, options.bookable ?? true, options.model ?? '', options.club ?? null]);

  const asha = await addUser('asha');
  const admin = await addUser('admin', 'admin');
  const owners = [], items = [];
  for (let i = 0; i < helpers; i++) {
    owners.push(await addUser(`helper${i}`));
    items.push(await addItem(owners[i]));
  }
  return { block, type, asha, admin, owners, items, addUser, addItem };
}

// A fair race. The test holds one row until every action is waiting for it, then lets go.
// Without this, a faster connection could finish before the others had even started.
export async function releaseTogether(pool, table, id, actions) {
  const holder = await pool.connect();
  try {
    await holder.query('BEGIN');
    await holder.query(`SELECT 1 FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
    const results = Promise.allSettled(actions.map((action) => action()));
    for (let waiting = 0, tries = 0; waiting < actions.length; tries++) {
      if (tries > 500) throw new Error(`Only ${waiting} of ${actions.length} actions reached the race`);
      await new Promise((r) => setTimeout(r, 20));
      ({ rows: [{ waiting }] } = await pool.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`));
    }
    await holder.query('COMMIT');
    return await results;
  } finally {
    holder.release();
  }
}

export const row = async (pool, table, id) => (await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0];

export const pingsOf = async (pool, askId) => Object.fromEntries(
  (await pool.query('SELECT user_id, status FROM pings WHERE ask_id = $1', [askId])).rows.map((p) => [p.user_id, p.status]));

// Pretends time has passed, by moving everything about one ask or booking into the past.
export const ageAsk = async (pool, askId, seconds) => {
  await pool.query('UPDATE asks SET next_round_at = next_round_at - make_interval(secs => $2) WHERE id = $1', [askId, seconds]);
  await pool.query('UPDATE pings SET sent_at = sent_at - make_interval(secs => $2) WHERE ask_id = $1', [askId, seconds]);
};
export const ageBooking = (pool, bookingId, minutes) => pool.query(
  `UPDATE bookings SET collect_by = collect_by - make_interval(mins => $2), confirmed_at = confirmed_at - make_interval(mins => $2),
     answer_by = answer_by - make_interval(mins => $2), check_by = check_by - make_interval(mins => $2),
     during = tstzrange(lower(during) - make_interval(mins => $2), upper(during) - make_interval(mins => $2)) WHERE id = $1`, [bookingId, minutes]);

// Nobody types the code. First both people get the question "did you hand it over?", and then that time runs out too.
export async function missPickup(pool, bookingId) {
  for (let i = 0; i < 2; i++) {
    await ageBooking(pool, bookingId, 11);
    await tick(pool);
  }
}

export const agePlans = (pool, minutes) => pool.query(
  `UPDATE plans SET answer_by = answer_by - make_interval(mins => $1) WHERE status = 'asking'`, [minutes]);

// The owner says yes to a booking.
export async function ownerSaysYes(pool, bookingId) {
  const { rows: [{ owner_id: userId }] } = await pool.query(
    'SELECT i.owner_id FROM bookings b JOIN items i ON i.id = b.item_id WHERE b.id = $1', [bookingId]);
  await confirmBooking(pool, { bookingId, userId });
  return bookingId;
}

// Every question that an open plan still waits for: [{ planId, bookingId, userId, role }].
export const questions = async (pool) => (await pool.query(
  `SELECT p.id AS "planId", m.booking_id AS "bookingId", x.role, x."userId" FROM plans p JOIN plan_moves m ON m.plan_id = p.id
   JOIN bookings b ON b.id = m.booking_id JOIN items i ON i.id = m.to_item_id
   CROSS JOIN LATERAL (VALUES ('borrower', b.borrower_id, m.borrower_yes), ('owner', i.owner_id, m.owner_yes)) x(role, "userId", yes)
   WHERE p.status = 'asking' AND x.yes IS NULL ORDER BY p.id, m.booking_id, x.role`)).rows;

// Everyone who is asked says yes, one after the other.
export async function everyoneAgrees(pool) {
  for (const { role, ...question } of await questions(pool)) await answerPlan(pool, { ...question, yes: true });
}

export const code = (expected) => (error) => error.code === expected;
export const soon = (minutes) => new Date(Date.now() + minutes * 60_000);
