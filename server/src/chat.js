// What two people write to each other, from the yes until the item is back. After that we delete it.

// The quick ones, which are one tap. People can also write their own words.
//   coming, here, late   before the pickup, from both people
//   returning            from the borrower, on the way back
export const MESSAGES = { coming: 'I am on my way', here: 'I am here', late: 'I am 10 minutes late', returning: 'I am coming to return it' };

const KINDS = `('message', 'place_asked', 'place_agreed', 'place_kept')`;

// The chat starts again when the booking moves to another owner, who must not read what the first one wrote. "b" is the booking.
export const CHAT_START = `COALESCE((SELECT max(id) FROM events WHERE booking_id = b.id AND what = 'moved'), 0)`;

// Everything both people said, in order, for person $1. The pickup is in it too, so it is clear what came before and after.
export const CHAT = `COALESCE((SELECT json_agg(json_build_object('id', e.id, 'what', e.what, 'text', e.note, 'mine', COALESCE(e.actor_id = $1, false), 'at', e.at) ORDER BY e.id)
  FROM events e WHERE e.booking_id = b.id AND e.id > ${CHAT_START}
    AND (e.what = 'out' OR (e.what IN ${KINDS} AND e.actor_id IN (b.borrower_id, i.owner_id)))), '[]')`;

// True when one of the two people of booking "b" reported the other, and no admin has decided yet. "i" is the item.
export const REPORTED = `EXISTS (SELECT 1 FROM reports r WHERE r.status = 'open'
  AND ((r.reporter_id = b.borrower_id AND r.reported_id = i.owner_id) OR (r.reporter_id = i.owner_id AND r.reported_id = b.borrower_id)))`;

async function forget(db, which, values) {
  // Lock first. The sender of the alerts may be busy with one of these messages, and then we wait for it.
  const { rows } = await db.query(
    `SELECT e.id FROM events e JOIN bookings b ON b.id = e.booking_id JOIN items i ON i.id = b.item_id
     WHERE e.what IN ${KINDS} AND NOT ${REPORTED} AND ${which} ORDER BY e.id FOR UPDATE OF e`, values);
  if (!rows.length) return;
  const ids = [rows.map((r) => r.id)];
  await db.query('DELETE FROM deliveries WHERE event_id = ANY($1)', ids); // an alert holds a copy of the words
  await db.query('DELETE FROM events WHERE id = ANY($1)', ids);
}

// The booking has ended, or it moves to another owner. After a report, the messages stay until an admin decides.
export const forgetChat = (db, bookingId) => forget(db, 'b.id = $1', [bookingId]);

// An admin has decided about a report, so nobody needs the old messages of these two people any more.
export const forgetChatsOf = (db, one, other) => forget(db,
  `b.status IN ('returned', 'released', 'cancelled', 'lost') AND $1::int IN (b.borrower_id, i.owner_id) AND $2::int IN (b.borrower_id, i.owner_id)`, [one, other]);
