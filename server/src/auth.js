// Signing in. A code by email proves the first time that the email is yours, and then you choose a password.
// After that the password is enough. A forgotten password needs a new code.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { transaction } from './db.js';
import { checkPassword, isPassword, scramblePassword } from './passwords.js';
import { fail, GENDERS } from './rules.js';

const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const SESSION_DAYS = 30;       // after this, the phone asks for the password again
const PASSWORD_TRIES = 10;     // for one email, in PASSWORD_MINUTES
const PASSWORD_MINUTES = 15;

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

// The code from the email, for a new account and for a forgotten password. Returns
//   { wrongCode, triesLeft }   for a wrong code
//   { newAccount, blocks }     the code is right, but we still need a password, a name and a campus (a "block")
//   { newPassword }            the code is right and there is an account, so we only need a new password
//   { token, created }         signed in
export async function signIn(pool, { secret, domains, adminEmails = [] }, { email, code, password, name, gender, room = '', spots = [], blockId, areaId = null }) {
  const address = cleanEmail(email, domains);
  const hash = password === undefined ? null : await scramblePassword(checkPassword(password, address)); // slow, so not inside the transaction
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
    const created = !user;
    if (user && !hash) return { newPassword: true };
    if (!user) {
      const { rows: blocks } = await db.query(`SELECT b.id, b.name, COALESCE((SELECT json_agg(json_build_object('id', a.id, 'name', a.name, 'gender', a.gender) ORDER BY length(a.name), a.name)
         FROM areas a WHERE a.block_id = b.id), '[]') AS areas FROM blocks b WHERE NOT b.demo ORDER BY b.name`);
      if (!hash || !name || !GENDERS.includes(gender) || !blocks.some((b) => b.id === blockId)) return { newAccount: true, blocks };
      ({ rows: [user] } = await db.query(
        `INSERT INTO users (block_id, email, name, room, spots, role, gender, area_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT id FROM areas WHERE id = $8 AND block_id = $1 AND (gender IS NULL OR gender = $7))) RETURNING id`,
        [blockId, address, name, room, spots, adminEmails.includes(address) ? 'admin' : 'student', gender, areaId]));
    }
    await db.query('INSERT INTO passwords (user_id, hash) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET hash = $2', [user.id, hash]);
    await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id]); // a new password signs out every other phone
    await db.query('DELETE FROM password_tries WHERE email = $1', [address]);
    await db.query('DELETE FROM login_codes WHERE email = $1', [address]); // each code works once
    return { token: await createSession(db, user.id, SESSION_DAYS), created };
  });
}

// Email and password. The answer is the same for a wrong password and for an email without an account.
export async function signInWithPassword(pool, { domains }, { email, password }) {
  const address = cleanEmail(email, domains);
  // Count the try before we check it, so many guesses at the same moment all count.
  await pool.query('DELETE FROM password_tries WHERE since < now() - make_interval(mins => $1)', [PASSWORD_MINUTES]);
  const { rowCount } = await pool.query(
    `INSERT INTO password_tries (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET tries = password_tries.tries + 1
     WHERE password_tries.tries < $2`, [address, PASSWORD_TRIES]);
  if (!rowCount) fail('SLOW_DOWN', `Too many wrong passwords. Wait ${PASSWORD_MINUTES} minutes, or tap “Forgot password”.`);
  const { rows: [user] } = await pool.query('SELECT u.id, p.hash FROM users u LEFT JOIN passwords p ON p.user_id = u.id WHERE u.email = $1', [address]);
  if (!(await isPassword(password, user?.hash))) fail('BAD_LOGIN', 'This email and password don’t match. If you have no password yet, tap “Forgot password”.');
  await pool.query('DELETE FROM password_tries WHERE email = $1', [address]);
  return { token: await createSession(pool, user.id, SESSION_DAYS) };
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
