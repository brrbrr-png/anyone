import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

// The database can drop a connection at any time, for example when the host restarts it. Node stops the whole server
// when nobody listens for that error, so we listen here: on waiting connections (the pool) and on busy ones (each client).
// Nothing else is needed. The query that was running fails, and the pool opens a new connection for the next one.
export function createPool(connectionString, options = {}) {
  const pool = new pg.Pool({ connectionString, ...options });
  const lost = (error) => console.error('Lost a database connection:', error.message);
  pool.on('error', lost);
  pool.on('connect', (client) => client.on('error', lost));
  return pool;
}

// Creates the tables. schema.sql comes first, because the other files build on it.
export async function applySchema(pool) {
  const folder = new URL('../db/', import.meta.url);
  const files = readdirSync(folder).filter((f) => f.endsWith('.sql') && f !== 'schema.sql').sort();
  for (const file of ['schema.sql', ...files]) await pool.query(readFileSync(new URL(file, folder), 'utf8'));
}

// Gives a database from an earlier version the columns that came later. It does nothing when they are there.
// Another server can be working at the same time, for example the old one during a deploy. This step and that server can
// then wait for each other. "transaction" tries again, and without it the new server would not start.
export async function upgradeSchema(pool) {
  const changes = readFileSync(new URL('../db/details.sql', import.meta.url), 'utf8');
  await transaction(pool, (db) => db.query(changes));
}

// Runs several queries as one unit: either all of them are saved or none are.
// Two of them can end up waiting for each other. PostgreSQL then stops one (40P01), and nothing of it
// is saved, so we simply run it again. That's why "work" must only touch the database.
// If PostgreSQL stops both, they must not start again at the same moment. So each one first waits for a short random time.
export async function transaction(pool, work) {
  for (let tries = 1; ; tries++) {
    try {
      return await runOnce(pool, work);
    } catch (error) {
      if (error.code !== '40P01' || tries === 3) throw error;
      await new Promise((next) => setTimeout(next, Math.random() * 100 * tries));
    }
  }
}

async function runOnce(pool, work) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

export const logEvent = (db, { ask = null, booking = null, actor = null, what, note = null, fromItem = null, plan = null }) =>
  db.query('INSERT INTO events (ask_id, booking_id, actor_id, what, note, from_item_id, plan_id) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [ask, booking, actor, what, note, fromItem, plan]);
