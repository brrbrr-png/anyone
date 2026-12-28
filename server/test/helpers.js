// Shared by the test files. Run them with "npm test", which starts the database first.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createPool } from '../src/db.js';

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
  await pool.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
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
    'INSERT INTO items (type_id, owner_id, bookable) VALUES ($1, $2, $3) RETURNING *', [options.typeId ?? type.id, owner.id, options.bookable ?? true]);

  const asha = await addUser('asha');
  const admin = await addUser('admin', 'admin');
  const owners = [], items = [];
  for (let i = 0; i < helpers; i++) {
    owners.push(await addUser(`helper${i}`));
    items.push(await addItem(owners[i]));
  }
  return { block, type, asha, admin, owners, items, addUser, addItem };
}

// A fair race. The test holds the ask's row until every action is waiting for it, then lets go.
// Without this, a faster connection could finish before the others had even started.
export async function releaseTogether(pool, askId, actions) {
  const holder = await pool.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM asks WHERE id = $1 FOR UPDATE', [askId]);
    const results = Promise.all(actions.map((action) => action()));
    results.catch(() => {}); // reported by the return below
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
  `UPDATE bookings SET collect_by = collect_by - make_interval(mins => $2),
     during = tstzrange(lower(during) - make_interval(mins => $2), upper(during) - make_interval(mins => $2)) WHERE id = $1`, [bookingId, minutes]);

export const code = (expected) => (error) => error.code === expected;
export const soon = (minutes) => new Date(Date.now() + minutes * 60_000);
