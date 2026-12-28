// The things people can lend.
import { transaction } from './db.js';
import { fail } from './rules.js';

export const itemTypes = async (pool) => (await pool.query('SELECT id, name, discreet, consumable FROM item_types ORDER BY name')).rows;

export const myItems = async (pool, userId) => (await pool.query(
  `SELECT i.id, i.type_id AS "typeId", t.name, i.club, i.bookable FROM items i JOIN item_types t ON t.id = i.type_id
   WHERE i.owner_id = $1 AND i.active ORDER BY t.name, i.id`, [userId])).rows;

export async function addItem(pool, userId, { typeId, bookable }) {
  const { rows: [item] } = await pool.query(
    `INSERT INTO items (type_id, owner_id, bookable)
     SELECT t.id, $2, $3 AND NOT t.discreet AND NOT t.consumable FROM item_types t
     WHERE t.id = $1 AND (SELECT count(*) FROM items WHERE owner_id = $2 AND active) < 30 RETURNING id`, [typeId, userId, bookable]);
  return item ?? fail('BAD_INPUT', 'Choose an item from the list. You can list up to 30.');
}

// The owner's standing yes to bookings. Switching it off stops new ones, and the ones they already have stay.
export async function setBookable(pool, userId, { itemId, bookable }) {
  const { rows: [item] } = await pool.query(
    `UPDATE items i SET bookable = $3 AND NOT t.discreet AND NOT t.consumable FROM item_types t
     WHERE i.id = $1 AND i.owner_id = $2 AND i.active AND t.id = i.type_id RETURNING i.id, i.bookable`, [itemId, userId, bookable]);
  return item ?? fail('NOT_FOUND', 'This item is not on your list.');
}

export function removeItem(pool, userId, itemId) {
  return transaction(pool, async (db) => {
    const { rowCount: mine } = await db.query('SELECT 1 FROM items WHERE id = $1 AND owner_id = $2 AND active FOR UPDATE', [itemId, userId]);
    if (!mine) fail('NOT_FOUND', 'This item is not on your list.');
    const { rowCount: busy } = await db.query(
      `SELECT 1 FROM bookings b WHERE item_id = $1 AND status IN ('held', 'out', 'late', 'disputed')
         AND NOT EXISTS (SELECT 1 FROM refusals WHERE booking_id = b.id AND owner_id = $2) LIMIT 1`, [itemId, userId]);
    if (busy) fail('ITEM_BUSY', 'Someone has booked or borrowed this item. Say "I can\'t" to the booking first, or remove it after the return.');
    await db.query('UPDATE items SET active = false WHERE id = $1', [itemId]);
  });
}

// What can be booked ahead in my block, and when it is already taken. It never says who booked it.
export const bookableItems = async (pool, user) => (await pool.query(
  `SELECT i.id, i.type_id AS "typeId", t.name, i.club, o.name AS owner,
          EXISTS (SELECT 1 FROM bookings WHERE item_id = i.id AND status IN ('late', 'disputed')) AS "notBack",
          COALESCE((SELECT json_agg(json_build_object('from', lower(during), 'to', upper(during)) ORDER BY lower(during))
                    FROM bookings WHERE item_id = i.id AND status IN ('held', 'out')), '[]') AS taken
   FROM items i JOIN item_types t ON t.id = i.type_id JOIN users o ON o.id = i.owner_id
   WHERE o.block_id = $1 AND i.owner_id <> $2 AND i.active AND i.bookable AND NOT o.blocked AND NOT t.discreet AND NOT t.consumable
   ORDER BY i.club IS NULL, t.name, i.id`, [user.block_id, user.id])).rows;
