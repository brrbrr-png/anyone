// Turns events ("Ravi accepted") into phone alerts ("Ravi has an iron for you").
import { transaction } from './db.js';
import { UNIT_LOST } from './planner.js';
import { fail } from './rules.js';

// ---------- Which phones ----------

// The browser gives us an address to send alerts to. We only accept the real alert services,
// so nobody can make our server send requests somewhere else.
const ALERT_SERVICES = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];

export async function saveSubscription(pool, userId, { endpoint, keys } = {}) {
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  const known = url?.protocol === 'https:' && ALERT_SERVICES.some((s) => url.hostname === s || url.hostname.endsWith(`.${s}`));
  if (!known || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string')
    fail('BAD_INPUT', 'This browser cannot receive alerts.');
  // If someone else signs in on the same phone, the alerts move to them.
  await pool.query(
    `INSERT INTO push_subscriptions (endpoint, user_id, keys) VALUES ($1, $2, $3)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = $2, keys = $3`,
    [endpoint, userId, { p256dh: keys.p256dh, auth: keys.auth }]);
}

export const removeSubscription = (pool, userId, endpoint) =>
  pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, userId]);

// ---------- What to say, and to whom ----------

const time = (date) => date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

const lasts = (minutes) => (minutes % 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`);

// Alerts with the same tag replace each other, so "Sorted" takes the place of the question on the phone.
async function alertsForAsk(pool, event) {
  const { rows: [ask] } = await pool.query(
    `SELECT a.*, t.name AS type, t.discreet FROM asks a JOIN item_types t ON t.id = a.type_id WHERE a.id = $1`, [event.ask_id]);
  const { rows: pings } = await pool.query('SELECT * FROM pings WHERE ask_id = $1', [event.ask_id]);
  const tag = `ask-${ask.id}`;
  const item = ask.discreet ? 'a private item' : `"${ask.type}"`;
  const sorted = () => pings.filter((p) => p.status === 'cleared')
    .map((p) => ({ userId: p.user_id, tag, title: 'Sorted, thanks!', body: 'You can ignore the last request.', silent: true }));

  switch (event.what) {
    case 'round':
    case 'asked_again': // the ones who were asked in the same step as this event
      return pings.filter((p) => p.status === 'waiting' && p.sent_at.getTime() === event.at.getTime())
        .map((p) => ({ userId: p.user_id, tag, title: `Can you lend ${item}?`, body: `Needed for ${lasts(ask.minutes)}. ${ask.discreet ? '' : p.reason}`.trim() }));
    case 'accepted': return sorted();
    case 'cancelled': return sorted();
    case 'expired': return [{ userId: ask.asker_id, tag, title: 'Nobody found this time', body: 'Open the app to share your request another way.' }];
    case 'reopened': return [{ userId: ask.asker_id, tag, title: 'Looking for someone else', body: 'Your helper could not make it, so we are asking again.' }];
    default: return [];
  }
}

async function alertsForBooking(pool, event) {
  const { rows: [b] } = await pool.query(
    `SELECT b.*, lower(b.during) AS starts, upper(b.during) AS ends, i.owner_id, t.name AS type, o.name AS owner, o.room, p.name AS borrower,
            (SELECT owner_id FROM items WHERE id = $2) AS old_owner_id, ${UNIT_LOST} AS unit_lost
     FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
     JOIN users o ON o.id = i.owner_id JOIN users p ON p.id = b.borrower_id WHERE b.id = $1`, [event.booking_id, event.from_item_id]);
  const to = (userId, title, body) => ({ userId, title, body, tag: `booking-${b.id}` });
  const both = (title, body) => [b.borrower_id, b.owner_id].filter((id) => id !== event.actor_id).map((id) => to(id, title, body));

  switch (event.what) {
    case 'accepted': return [to(b.borrower_id, `${b.owner} said yes!`, `Pick up "${b.type}" by ${time(b.collect_by)}.`)];
    case 'booked': return [to(b.owner_id, `${b.borrower} booked "${b.type}"`, `From ${time(b.starts)} to ${time(b.ends)}.`)];
    case 'cancelled': return both('Booking cancelled', `"${b.type}" is free again.`);
    case 'released': return both('Pickup released', `${event.note}. "${b.type}" is no longer reserved.${
      b.ask_id || b.any_unit || b.starts <= event.at ? '' : ' You can book any other one instead.'}`);
    case 'due_soon': return [to(b.borrower_id, `Please return "${b.type}" soon`, `It is due back at ${time(b.ends)}.`)];
    case 'late': return both(`"${b.type}" is late`, 'Please return it, or confirm that it came back.');
    case 'at_risk': return b.any_unit || !b.unit_lost ? [] : [ // with any_unit, the planner tells them what it found
      to(b.borrower_id, 'Your booking may be delayed', `"${b.type}" has not come back yet. If it stays out, we will look for another one.`)];
    case 'moved': return b.status !== 'held' ? [] : [
      to(b.borrower_id, 'Your pickup place changed', `Your "${b.type}" now comes from ${b.owner}, room ${b.room}. ${b.starts > event.at ? 'The time is the same.' : `Pick it up by ${time(b.collect_by)}.`}`),
      ...(b.old_owner_id === b.owner_id ? [] : [
        to(b.owner_id, `${b.borrower} will collect your "${b.type}"`, `From ${time(b.starts)} to ${time(b.ends)}. Their first one is not available. If you can't, please tell us in the app.`),
        to(b.old_owner_id, 'A booking moved', `${b.borrower} will use another "${b.type}", so yours is not needed at ${time(b.starts)}.`)])];
    case 'still_looking': return b.status !== 'held' ? [] : [
      to(b.borrower_id, 'Your booking needs another owner', `The "${b.type}" you booked is not available, and no other one is free yet. We keep looking until ${time(b.starts)}.`)];
    case 'starts_soon': return b.status !== 'held' ? [] : [
      to(b.borrower_id, `"${b.type}" at ${time(b.starts)}`, `Pick it up from ${b.owner}, room ${b.room}.`),
      to(b.owner_id, `${b.borrower} comes at ${time(b.starts)}`, `For your "${b.type}". If you can't, please tell us in the app now.`)];
    case 'disputed': return both('A problem was reported', `Your block admin will look at "${b.type}".`);
    case 'lost': return both('Problem settled', `"${b.type}" was marked as lost.`);
    default: return [];
  }
}

export async function alertsFor(pool, event) {
  const alerts = [];
  if (event.booking_id) alerts.push(...await alertsForBooking(pool, event));
  if (event.ask_id && (!event.booking_id || event.what === 'accepted')) alerts.push(...await alertsForAsk(pool, event));
  return alerts;
}

// ---------- Sending ----------

// Events are ticked off first and sent afterwards. If the server stops in between, an alert can be missed,
// but nobody is ever alerted twice. The app itself always shows the true state.
export async function sendDueAlerts(pool, send) {
  const events = await transaction(pool, async (db) => (await db.query(
    `UPDATE events SET alerted = true WHERE id IN (
       SELECT id FROM events WHERE NOT alerted ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING *`)).rows);
  const alerts = (await Promise.all(events.sort((a, b) => a.id - b.id).map((e) => alertsFor(pool, e)))).flat();
  await Promise.all(alerts.map((alert) => sendAlert(pool, send, alert)));
  return alerts;
}

// Returns how many of the person's phones got it.
export async function sendAlert(pool, send, { userId, ...message }) {
  const { rows: phones } = await pool.query('SELECT * FROM push_subscriptions WHERE user_id = $1', [userId]);
  const results = await Promise.all(phones.map(async ({ endpoint, keys }) => {
    try {
      await send({ endpoint, keys }, JSON.stringify(message));
      return true;
    } catch (error) {
      // 404 and 410 mean the person turned alerts off or removed the app.
      if ([404, 410].includes(error.statusCode)) await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
      else console.error('Alert failed:', error.statusCode ?? error.message);
      return false;
    }
  }));
  return results.filter(Boolean).length;
}
