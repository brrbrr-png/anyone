// The numbers and checks that every part of the app shares.
export const ROUND_SECONDS = 120;   // how long a group has before the next one is asked
export const COLLECT_SECONDS = 600; // how long an item is kept for someone, and how long the next person waits for one that just became late
export const NEAR_HOURS = 2;          // someone who was at the meeting place this recently is asked first
export const MAX_SPOTS = 3;           // places where someone spends most of their time. With all of them, the answer says nothing
export const HANDOVER_SECONDS = 600;  // how long both people have to answer "did you hand it over?"
export const MAX_ROUNDS = 4;
export const QUIET_SECONDS = 7200;   // how long a request waits before we ask "do you still need it?"
export const STILL_SECONDS = 1800;   // how long the borrower has to answer that
export const AGAIN_SECONDS = 900;    // how often a waiting request looks for people who were not asked yet
export const OFFER_SECONDS = 900;    // how long a late yes waits for the borrower
export const LATE_OFFER_HOURS = 12;  // how long after its end a request can still get an offer
export const MAX_OFFERS = 3;         // open requests that one person can answer at the same time without being asked
export const DAILY_ASKS = 10;       // nobody is asked more often than this in one day
export const MAX_SUGGESTIONS = 3;    // new items that one person can have waiting for the admin
export const MAX_WRONG_CODES = 5;
export const CODES_AN_HOUR = 30;     // sign-in codes that one internet address can ask for. A Wi-Fi shares one address
export const CODES_A_DAY = 100;      // the same for a day. Our email service sends 300 a day, so one address can't use them all
export const MAX_MESSAGES = 200;      // what one person can write in one booking
export const MESSAGES_A_MINUTE = 12;
export const MAX_PLACES = 3;         // how often one person can suggest another meeting place for one booking
export const LATE_MINUTES = 10;      // how much longer the pickup waits after "10 minutes late" or a new place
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

export const GENDERS = ['female', 'male'];

// Some clothes, and private items (see item-types.js). The first one is for SQL: can this lender give this kind of item to this
// borrower? The second one is the same rule in JavaScript, and the third one says who sees the item at all.
export const SUITS = (audience, lender, borrower) => `(${audience} = 'all' OR COALESCE(${lender} = ${borrower} AND (${audience} = 'same' OR ${lender} = 'female'), false))`;
export const suits = (audience, lender, borrower) => !audience || audience === 'all'
  || (Boolean(lender) && lender === borrower && (audience === 'same' || lender === 'female'));
export const SEES = (audience, gender) => `(${audience} <> 'women' OR COALESCE(${gender} = 'female', false))`;

// Everyone who reported this person, or whom this person reported. The app never matches them again, also after an
// admin closed the report. A loan that they already have goes on.
export const NEVER_WITH = (person) => `SELECT CASE WHEN reporter_id = ${person} THEN reported_id ELSE reporter_id END AS id
  FROM reports WHERE ${person} IN (reporter_id, reported_id)`;

// An admin never decides about themselves.
export const checkNotOwnCase = (adminId, ...people) => {
  if (people.includes(adminId)) fail('OWN_CASE', 'This is about you, so another admin must decide it.');
};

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
