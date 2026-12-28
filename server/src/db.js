import pg from 'pg';

export const createPool = (connectionString, options = {}) => new pg.Pool({ connectionString, ...options });

// Runs several queries as one unit: either all of them are saved or none are.
export async function transaction(pool, work) {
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

export const logEvent = (db, { ask = null, booking = null, actor = null, what, note = null }) =>
  db.query('INSERT INTO events (ask_id, booking_id, actor_id, what, note) VALUES ($1, $2, $3, $4, $5)',
    [ask, booking, actor, what, note]);
