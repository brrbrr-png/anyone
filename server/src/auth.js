// Signing in without passwords: we email a 6-digit code, and a correct code gives the phone a token.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { transaction } from './db.js';
import { fail, GENDERS } from './rules.js';

const CODE_MINUTES = 10;
const MAX_TRIES = 5;

const fingerprint = (token) => createHash('sha256').update(token).digest('hex');
const scramble = (secret, email, code) => createHmac('sha256', secret).update(`login:${email}:${code}`).digest('hex');

export function cleanEmail(email, domains) {
  const clean = String(email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(clean) || !domains.includes(clean.split('@')[1]))
    fail('BAD_EMAIL', `Please use your college email (${domains.map((d) => `@${d}`).join(' or ')}).`);
  return clean;
}

export async function sendCode(pool, { secret, domains, sendEmail }, { email }) {
  const address = cleanEmail(email, domains);
  const code = String(randomInt(1_000_000)).padStart(6, '0');
  // Only one code a minute, even if the button is tapped many times at once.
  const { rowCount } = await pool.query(
    `INSERT INTO login_codes (email, code_hash) VALUES ($1, $2)
     ON CONFLICT (email) DO UPDATE SET code_hash = $2, tries = 0, sent_at = now()
     WHERE login_codes.sent_at < now() - interval '1 minute'`, [address, scramble(secret, address, code)]);
  if (!rowCount) fail('TOO_SOON', 'We just sent you a code. Please wait a minute before asking for another.');
  try {
    await sendEmail(address, code);
  } catch (error) {
    await pool.query('DELETE FROM login_codes WHERE email = $1', [address]); // so they can try again straight away
    throw error;
  }
}

// Returns { token } when signed in, { wrongCode, triesLeft } for a wrong code, or { newAccount, blocks }
// when the code is right but we still need a name and a campus (a "block").
export function signIn(pool, { secret, domains, adminEmails = [] }, { email, code, name, gender, room = '', spots = [], blockId, areaId = null }) {
  const address = cleanEmail(email, domains);
  return transaction(pool, async (db) => {
    const { rows: [login] } = await db.query(
      `SELECT * FROM login_codes WHERE email = $1 AND sent_at > now() - make_interval(mins => $2) AND tries < $3 FOR UPDATE`,
      [address, CODE_MINUTES, MAX_TRIES]);
    if (!login) fail('CODE_EXPIRED', 'This code has expired. Please ask for a new one.');
    // Returned rather than thrown, because throwing would undo the attempt counter.
    if (!timingSafeEqual(Buffer.from(login.code_hash), Buffer.from(scramble(secret, address, String(code))))) {
      await db.query('UPDATE login_codes SET tries = tries + 1 WHERE email = $1', [address]);
      return { wrongCode: true, triesLeft: MAX_TRIES - login.tries - 1 };
    }

    let { rows: [user] } = await db.query('SELECT id FROM users WHERE email = $1', [address]);
    if (!user) {
      const { rows: blocks } = await db.query(`SELECT b.id, b.name, COALESCE((SELECT json_agg(json_build_object('id', a.id, 'name', a.name) ORDER BY length(a.name), a.name)
         FROM areas a WHERE a.block_id = b.id), '[]') AS areas FROM blocks b WHERE NOT b.demo ORDER BY b.name`);
      if (!name || !GENDERS.includes(gender) || !blocks.some((b) => b.id === blockId)) return { newAccount: true, blocks };
      ({ rows: [user] } = await db.query(
        `INSERT INTO users (block_id, email, name, room, spots, role, gender, area_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT id FROM areas WHERE id = $8 AND block_id = $1)) RETURNING id`,
        [blockId, address, name, room, spots, adminEmails.includes(address) ? 'admin' : 'student', gender, areaId]));
    }
    await db.query('DELETE FROM login_codes WHERE email = $1', [address]); // each code works once
    return { token: await createSession(db, user.id, 30) };
  });
}

export async function createSession(db, userId, days) {
  const token = randomBytes(32).toString('base64url');
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))',
    [fingerprint(token), userId, days]);
  return token;
}

export async function userFromToken(pool, token) {
  const { rows: [user] } = await pool.query(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [fingerprint(token ?? '')]);
  return user ?? fail('NOT_SIGNED_IN', 'Please sign in.');
}

export const signOut = (pool, token) => pool.query('DELETE FROM sessions WHERE token_hash = $1', [fingerprint(token)]);
