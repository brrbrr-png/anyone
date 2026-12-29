// The things people can lend.
import { GROUPS } from '../db/item-types.js';
import { transaction } from './db.js';
import { fail, MAX_SUGGESTIONS, NEVER_WITH, SEES, SUITS } from './rules.js';

// The list for this person, with what their campus added itself.
const TYPES = `SELECT id, name, group_name AS "group", models, discreet, consumable, ${SEES('audience', '$2')} AS sees FROM item_types
  WHERE block_id IS NULL OR block_id = $1 ORDER BY name`;
const allTypes = async (pool, user) => (await pool.query(TYPES, [user.block_id, user.gender])).rows;
export const itemTypes = async (pool, user) => (await allTypes(pool, user)).filter((t) => t.sees).map(({ sees, ...type }) => type);

// ---------- An item that is not in the list ----------

const plain = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const pairs = (text) => new Set(Array.from({ length: text.length - 1 }, (_, i) => text.slice(i, i + 2)));

// True for "calculater" and "Scientific calculator", or "bucket big" and "Bucket", but not for "Kettle" and "Bucket".
export function looksLike(a, b) {
  const [short, long] = [plain(a), plain(b)].sort((x, y) => x.length - y.length);
  const alike = (x, y) => { const p = pairs(x), q = pairs(y); return 2 * [...p].filter((pair) => q.has(pair)).length / (p.size + q.size) >= 0.6; };
  return long.split(' ').includes(short) || alike(short, long) || long.split(' ').some((word) => word.length > 3 && short.split(' ').some((s) => s.length > 3 && alike(s, word)));
}

// First we show what is almost the same, so the list doesn't get the same thing twice. "sure" skips that.
export function suggestType(pool, user, { name, group, sure }) {
  if (!Object.hasOwn(GROUPS, group)) fail('BAD_INPUT', 'Choose a group.');
  if (plain(name).length < 2) fail('BAD_INPUT', 'Write the name of the item.');
  return transaction(pool, async (db) => {
    await db.query('SELECT 1 FROM blocks WHERE id = $1 FOR NO KEY UPDATE', [user.block_id]); // two people can suggest the same thing at once
    if (user.blocked) fail('BLOCKED', 'Your account is blocked. Please talk to an admin.');
    const all = await allTypes(db, user), types = all.filter((t) => t.sees), same = all.find((t) => plain(t.name) === plain(name));
    if (same && !same.sees) fail('NOT_FOR_YOU', 'This item is already in the app, but only women can use it there.');
    if (same) return { similar: [same], same: true };
    const { rows: open } = await db.query(
      `SELECT s.name, s.user_id FROM suggestions s JOIN users u ON u.id = s.user_id WHERE s.status = 'open' AND u.block_id = $1`, [user.block_id]);
    if (open.some((s) => plain(s.name) === plain(name))) fail('ALREADY_SENT', 'This item already waits for an admin.');
    if (open.filter((s) => s.user_id === user.id).length >= MAX_SUGGESTIONS) fail('TOO_MANY', `You already have ${MAX_SUGGESTIONS} items that wait for an admin.`);
    const similar = types.filter((t) => looksLike(name, t.name)).slice(0, 4);
    if (similar.length && !sure) return { similar };
    await db.query('INSERT INTO suggestions (user_id, name, group_name) VALUES ($1, $2, $3)', [user.id, name, group]);
    return { sent: true };
  });
}

export const mySuggestions = async (pool, userId) => (await pool.query(
  `SELECT id, name, status, type_id AS "typeId" FROM suggestions s WHERE user_id = $1 AND created_at > now() - interval '30 days'
     AND NOT EXISTS (SELECT 1 FROM items WHERE owner_id = $1 AND type_id = s.type_id) ORDER BY id DESC LIMIT 5`, [userId])).rows;

export const myItems = async (pool, userId) => (await pool.query(
  `SELECT i.id, i.type_id AS "typeId", t.name, i.model, i.note, i.club, i.bookable, i.giveaway FROM items i JOIN item_types t ON t.id = i.type_id
   WHERE i.owner_id = $1 AND i.active ORDER BY t.name, i.id`, [userId])).rows;

// "giveaway" lets people keep the item. Then it can't be promised for later, because it may be gone by then.
export async function addItem(pool, userId, { typeId, model = '', note = '', bookable, giveaway = false }) {
  const { rows: [item] } = await pool.query(
    `INSERT INTO items (type_id, owner_id, model, note, giveaway, bookable)
     SELECT t.id, $2, $4, $5, $6 AND NOT t.consumable, $3 AND NOT $6 AND NOT t.discreet AND NOT t.consumable FROM item_types t
     WHERE t.id = $1 AND EXISTS (SELECT 1 FROM users u WHERE u.id = $2 AND (t.block_id IS NULL OR t.block_id = u.block_id) AND ${SEES('t.audience', 'u.gender')}) AND (SELECT count(*) FROM items WHERE owner_id = $2 AND active) < 30 RETURNING id`, [typeId, userId, bookable, model, note, giveaway]);
  return item ?? fail('BAD_INPUT', 'Choose an item from the list. You can list up to 30.');
}

// True when someone counts on item $1 of owner $2. A booking that the owner refused doesn't count.
const IN_USE = `SELECT 1 FROM bookings b WHERE item_id = $1 AND status IN ('held', 'out', 'late', 'disputed')
  AND NOT EXISTS (SELECT 1 FROM refusals WHERE booking_id = b.id AND owner_id = $2) LIMIT 1`;

const lockItem = async (db, userId, itemId) => (await db.query(
  'SELECT * FROM items WHERE id = $1 AND owner_id = $2 AND active FOR UPDATE', [itemId, userId])).rows[0]
  ?? fail('NOT_FOUND', 'This item is not on your list.');

// "bookable" lets people ask for the item ahead. Switching it off stops new requests, and the bookings
// that were already made stay. The model and "giveaway" can't change while
// someone counts on them.
export function changeItem(pool, userId, { itemId, bookable, model, note, giveaway }) {
  return transaction(pool, async (db) => {
    const item = await lockItem(db, userId, itemId);
    if (model !== undefined && model !== item.model && (await db.query(IN_USE, [itemId, userId])).rowCount)
      fail('ITEM_BUSY', 'Someone has booked or borrowed this item, so its model cannot change now.');
    if (giveaway !== undefined && giveaway !== item.giveaway && (await db.query(IN_USE, [itemId, userId])).rowCount)
      fail('ITEM_BUSY', 'Someone has booked or borrowed this item, so you cannot change whether they keep it.');
    const { rows: [changed] } = await db.query(
      `UPDATE items i SET bookable = $2 AND NOT $5 AND NOT t.discreet AND NOT t.consumable, model = $3, note = $4, giveaway = $5 AND NOT t.consumable FROM item_types t
       WHERE i.id = $1 AND t.id = i.type_id RETURNING i.id, i.bookable, i.model, i.note, i.giveaway`,
      [itemId, bookable ?? item.bookable, model ?? item.model, note ?? item.note, giveaway ?? item.giveaway]);
    return changed;
  });
}

export function removeItem(pool, userId, itemId) {
  return transaction(pool, async (db) => {
    await lockItem(db, userId, itemId);
    const { rowCount: busy } = await db.query(IN_USE, [itemId, userId]);
    if (busy) fail('ITEM_BUSY', 'Someone has booked or borrowed this item. Say "I can\'t" to the booking first, or remove it after the return.');
    await db.query('UPDATE items SET active = false WHERE id = $1', [itemId]);
  });
}

// What can be booked ahead in my block, and when it is already taken. It never says who booked it, or that an owner is away.
export const bookableItems = async (pool, user) => (await pool.query(
  `SELECT i.id, i.type_id AS "typeId", t.name, i.model, i.club,
          EXISTS (SELECT 1 FROM bookings WHERE item_id = i.id AND status IN ('late', 'disputed')) AS "notBack",
          COALESCE((SELECT json_agg(json_build_object('from', lower(during), 'to', upper(during)) ORDER BY lower(during))
                    FROM taken WHERE item_id = i.id), '[]') AS taken
   FROM items i JOIN item_types t ON t.id = i.type_id JOIN users o ON o.id = i.owner_id
   WHERE o.block_id = $1 AND i.owner_id <> $2 AND i.active AND i.bookable AND NOT o.blocked AND NOT t.discreet AND NOT t.consumable
     AND ${SUITS('t.audience', 'o.gender', '$3')} AND o.id NOT IN (${NEVER_WITH('$2')})
   ORDER BY i.club IS NULL, t.name, i.id`, [user.block_id, user.id, user.gender])).rows;
