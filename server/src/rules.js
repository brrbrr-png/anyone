// The numbers and checks that every part of the app shares.
export const ROUND_SECONDS = 120;   // how long a group has before the next one is asked
export const COLLECT_SECONDS = 600; // how long an item is kept for someone
export const MAX_ROUNDS = 4;
export const DAILY_ASKS = 10;       // nobody is asked more often than this in one day
export const MAX_WRONG_CODES = 5;
export const MAX_UPCOMING = 3;      // bookings one person can have waiting
export const START_REMIND_MINUTES = 30; // how long before a booking starts we remind both people
export const ANSWER_MINUTES = 10;   // the least time someone gets to answer a request or a plan
export const ANSWER_HOURS = 12;     // the most time an owner gets to answer a request
export const CHECK_HOURS = 2;       // how long before the start we ask an owner "is this still OK?"
export const CLAIM_HOURS = 24;      // how long an owner has to disagree with "I returned it"
export const REMIND_MINUTES = 15;   // how long before the return time we send a reminder

// A rule was broken. The message is safe to show to the user.
export class RuleError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export const fail = (code, message, details) => { throw new RuleError(code, message, details); };

// Locks the person's row, so two requests from the same person are handled one after the other.
export async function checkCanBorrow(db, userId) {
  const { rows: [user] } = await db.query('SELECT * FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
  if (!user) fail('NOT_FOUND', 'We could not find your account.');
  if (user.blocked) fail('BLOCKED', 'Your account is blocked. Please talk to an admin.');
  const { rows: [open] } = await db.query(
    `SELECT status FROM bookings WHERE borrower_id = $1 AND ((status = 'late' AND claimed_back_at IS NULL)
       OR status = 'disputed' OR (status = 'lost' AND NOT forgiven)) ORDER BY status = 'lost' LIMIT 1`, [userId]);
  if (open?.status === 'late') fail('RETURN_FIRST', 'Please return the item you still have before borrowing another.');
  if (open?.status === 'disputed') fail('RETURN_FIRST', 'An admin must settle the problem with your last item first.');
  if (open) fail('LOST_ITEM', 'An item that you borrowed was lost. An admin must allow you to borrow again.');
  return user;
}
