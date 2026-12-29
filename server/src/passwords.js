// Keeps passwords safe. We store only a slow, salted scramble (scrypt), so nobody can read a password, not even us.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { fail } from './rules.js';

export const MIN_PASSWORD = 8;
const MAX_PASSWORD = 100;
const slow = promisify(scrypt); // Node's normal strength: 16 MB of memory for each try

export function checkPassword(password, email) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD)
    fail('BAD_PASSWORD', `Use ${MIN_PASSWORD} to ${MAX_PASSWORD} characters for your password.`);
  if ([email, email.split('@')[0]].includes(password.trim().toLowerCase())) fail('BAD_PASSWORD', 'Your password can’t be your email.');
  return password;
}

export async function scramblePassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('base64url')}.${(await slow(password, salt, 32)).toString('base64url')}`;
}

// Without a stored password it still does the same slow work. So the time never shows who has an account.
export async function isPassword(password, stored) {
  const [salt, hash] = (stored ?? `${'A'.repeat(22)}.${'A'.repeat(43)}`).split('.').map((part) => Buffer.from(part, 'base64url'));
  return timingSafeEqual(await slow(password, salt, 32), hash) && Boolean(stored);
}
