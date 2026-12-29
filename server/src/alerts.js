// Turns events ("Ravi accepted") into phone alerts ("Ravi has an iron for you").
import { MESSAGES } from './chat.js';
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

const inIndia = (date, parts) => date.toLocaleString('en-IN', { ...parts, timeZone: 'Asia/Kolkata' });
const DAY = { weekday: 'short', day: 'numeric', month: 'short' };
const clock = (date) => inIndia(date, { hour: 'numeric', minute: '2-digit' });
// Says the day too, unless it is today.
const time = (date) => (inIndia(date, DAY) === inIndia(new Date(), DAY) ? clock(date) : `${inIndia(date, DAY)}, ${clock(date)}`);
// The type and the model, for example: Calculator (Casio fx-991EX)
const ITEM_NAME = `t.name || CASE WHEN i.model = '' THEN '' ELSE ' (' || i.model || ')' END`;

const lasts = (minutes) => (minutes % 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`);

// A description, as people wrote it. A phone shows alerts as plain text, so nothing in it can run.
const quote = (note) => (note ? ` “${note}”` : '');
// "Library, main door" becomes "At the Library?", so people who aren't near can ignore the alert at once.
const near = (place) => {
  const name = place.split(',')[0].trim();
  return name && `At ${/^(the|block|hostel)\b/i.test(name) ? '' : 'the '}${name}? `;
};
const spot = (place) => (place ? ` Meet at: ${place}.` : '');

// Alerts with the same tag replace each other, so "Sorted" takes the place of the question on the phone.
async function alertsForAsk(pool, event) {
  const { rows: [ask] } = await pool.query(
    `SELECT a.*, t.name AS type, t.discreet, t.consumable FROM asks a JOIN item_types t ON t.id = a.type_id WHERE a.id = $1`, [event.ask_id]);
  const { rows: pings } = await pool.query('SELECT * FROM pings WHERE ask_id = $1', [event.ask_id]);
  const tag = `ask-${ask.id}`;
  // A private item shows neither its name, the place nor the description, because others can see a locked phone.
  const item = ask.discreet ? 'a private item' : `"${ask.model ? `${ask.type} (${ask.model})` : ask.type}"`;
  const endedNow = (p) => ['too_late', 'refused'].includes(p.status) && p.offer_at?.getTime() === event.at.getTime();
  // "Sorted" only when the borrower really has one. People whose offer just ended get a real alert, because they may be waiting.
  const over = (title, body) => pings.filter((p) => p.status === 'cleared' || endedNow(p))
    .map((p) => ({ userId: p.user_id, tag, title, body, silent: !endedNow(p) }));

  switch (event.what) {
    case 'round':
    case 'asked_again': // the ones who were asked in the same step as this event
      return pings.filter((p) => p.status === 'waiting' && p.sent_at.getTime() === event.at.getTime())
        .map((p) => ({ userId: p.user_id, question: ask.id, tag, title: `${ask.discreet ? '' : near(ask.place)}Someone needs ${item}`,
          body: `Now${ask.consumable ? '' : `, for ${lasts(ask.minutes)}`}.${ask.discreet ? '' : `${spot(ask.place)}${quote(ask.note)}`}` }));
    case 'accepted':
    case 'offer_taken': return over('Sorted, thanks!', 'Someone else was faster. You can ignore the last request.');
    case 'cancelled': return over('Not needed any more', 'They ended the request. You can ignore it.');
    case 'offer_refused': return over('Not needed any more', 'They do not need it now. Thank you for offering.');
    case 'offer_ended': return over('No answer yet', 'They did not answer, so you do not need to wait.');
    case 'quiet': return ask.round ? [{ userId: ask.asker_id, tag, title: 'Nobody said yes yet', body: 'Your request stays open. We tell you when someone can help.' }] : [];
    case 'offered': return pings.filter((p) => p.status === 'offered' && p.user_id === event.actor_id)
      .map(() => ({ userId: ask.asker_id, tag, title: `Someone can give you ${item}`, body: 'Do you still need it? Please answer in the app.' }));
    case 'still_need': return [{ userId: ask.asker_id, tag, title: `Do you still need ${item}?`, body: 'Without an answer, we end your request soon.' }];
    case 'expired': return [{ userId: ask.asker_id, tag, title: 'Your request has ended', body: `Open the app to ask again${ask.consumable ? '' : ', now or for later'}.` }];
    case 'reopened': return [{ userId: ask.asker_id, tag, title: 'Looking for someone else', body: 'The first pickup did not happen, so we are asking other people.' }];
    default: return [];
  }
}

// The admins of the campus where this person is. No names, because others can see a locked phone.
const toAdmins = async (pool, personId, title) => (await pool.query(
  `SELECT a.id FROM users a JOIN users p ON p.block_id = a.block_id WHERE p.id = $1 AND a.role = 'admin' AND NOT a.blocked`, [personId]))
  .rows.map(({ id }) => ({ userId: id, title, body: 'Open Admin in the app.', tag: 'admin' }));

async function alertsForBooking(pool, event) {
  const { rows: [b] } = await pool.query(
    `SELECT b.*, lower(b.during) AS starts, upper(b.during) AS ends, i.owner_id, ${ITEM_NAME} AS type, t.discreet, o.name AS owner, p.name AS borrower, i.note AS item_note, t.consumable OR i.giveaway AS keep,
            COALESCE(NULLIF(b.place, ''), CASE WHEN o.room <> '' THEN 'Room ' || o.room END, '') AS meet,
            (SELECT owner_id FROM items WHERE id = $2) AS old_owner_id, ${UNIT_LOST} AS unit_lost
     FROM bookings b JOIN items i ON i.id = b.item_id JOIN item_types t ON t.id = i.type_id
     JOIN users o ON o.id = i.owner_id JOIN users p ON p.id = b.borrower_id WHERE b.id = $1`, [event.booking_id, event.from_item_id]);
  const to = (userId, title, body) => ({ userId, title, body, tag: `booking-${b.id}` });
  const both = (title, body) => [b.borrower_id, b.owner_id].filter((id) => id !== event.actor_id).map((id) => to(id, title, body));

  const sender = event.actor_id === b.owner_id ? b.owner : b.borrower;
  // A private item has no name and no description here either, because others can see a locked phone.
  const item = b.discreet ? 'the item' : `"${b.type}"`, itsItem = b.discreet ? 'The item' : item, yours = b.discreet ? 'your item' : `your ${item}`;
  const about = b.discreet ? '' : quote(b.item_note);

  switch (event.what) {
    case 'accepted': return [to(b.borrower_id, `${b.owner} said yes!`, `Pick up ${item} by ${time(b.collect_by)}.${b.keep ? ' You can keep it.' : ''}${spot(b.meet)}${about}`)];
    case 'booked': return [
      to(b.owner_id, `Can you lend ${yours}?`, `From ${time(b.starts)} to ${time(b.ends)}.${spot(b.place)}${quote(b.note)} Please answer in the app by ${time(b.answer_by)}.`)];
    case 'confirmed': return [to(b.borrower_id, `${b.owner} said yes`, `${itsItem} is yours from ${time(b.starts)} to ${time(b.ends)}.${spot(b.meet)}${about}`)];
    case 'offer_taken': return [to(b.owner_id, `${b.borrower} still needs it`, `Please bring it by ${time(b.collect_by)}.${spot(b.meet)}`)];
    case 'message': return !Object.values(MESSAGES).includes(event.note) ? both(`${sender} sent you a message`, b.discreet ? 'Open the app to read it.' : event.note) : both(`${sender}: ${event.note}`, `${b.status === 'held' ? `The pickup is by ${time(b.collect_by)}.` : 'It is about the return.'}${spot(b.meet)}`);
    case 'place_asked': return both(`${sender} wants to meet at another place`, `${event.note}? Please answer in the app.`);
    case 'place_agreed': return both(`${sender} agreed`, `The new meeting place is: ${event.note}.`);
    case 'place_kept': return both(`${sender} wants to keep the old place`, b.meet ? `Meet at: ${b.meet}.` : 'You can suggest another one.');
    case 'check': return b.check_by === null ? [] : [
      to(b.owner_id, 'Is this still OK?', `${b.borrower} comes for ${yours} at ${time(b.starts)}. Please tap yes or "I can't" in the app.`)];
    case 'unsure': return !b.unsure || b.status !== 'held' ? [] : [
      to(b.borrower_id, 'Your booking is not certain', `${b.owner} has not answered us about ${item} at ${time(b.starts)}. Your booking stays${
        b.any_unit ? ', and we look for a backup.' : ', but you can cancel it and book another one.'}`)];
    case 'cancelled': return both(b.confirmed_at === null ? 'Request cancelled' : 'Booking cancelled', `${itsItem} is free again.`);
    case 'released': return both(b.confirmed_at === null ? 'Request closed' : 'Pickup released', `${event.note}. ${itsItem} is no longer reserved.${
      b.ask_id || b.any_unit || b.starts <= event.at ? '' : ' You can ask for another one instead.'}`);
    case 'due_soon': return [to(b.borrower_id, `Please return ${item} soon`, `It is due back at ${time(b.ends)}.`)];
    case 'says_returned': return [to(b.owner_id, `Do you have ${item} back?`, `${b.borrower} says that they returned it. Please answer in the app. After 24 hours without an answer, we close the loan.`)];
    case 'late': return b.claimed_back_at ? [] : both(`${itsItem} is late`, 'Please return it, or confirm that it came back.');
    case 'at_risk': return !b.unit_lost || (b.any_unit && b.starts > event.at) ? [] : [ // before the start of an any_unit booking, the planner tells them what it found
      to(b.borrower_id, 'Your booking may be delayed', `${itsItem} has not come back yet. If it stays out, we will look for another one.`)];
    case 'moved': return b.status !== 'held' ? [] : [
      to(b.borrower_id, 'Your pickup place changed', `${itsItem} now comes from ${b.owner}.${spot(b.meet)}${about} ${b.starts > event.at ? 'The time is the same.' : `Pick it up by ${time(b.collect_by)}.`}`),
      ...(b.old_owner_id === b.owner_id ? [] : [
        to(b.owner_id, `${b.borrower} will collect ${yours}`, `From ${time(b.starts)} to ${time(b.ends)}. Their first one is not available. If you can't, please tell us in the app.`),
        to(b.old_owner_id, 'A booking moved', `${b.borrower} will use another ${b.type}, so yours is not needed at ${time(b.starts)}.`)])];
    case 'still_looking': return b.status !== 'held' ? [] : [
      to(b.borrower_id, 'Your booking needs another owner', `The ${b.type} you booked is not available, and no other one is free yet. We keep looking until ${time(b.starts)}.`)];
    case 'starts_soon': return b.status !== 'held' ? [] : [
      to(b.borrower_id, `${itsItem} at ${time(b.starts)}`, `Pick it up from ${b.owner}.${spot(b.meet)}`),
      to(b.owner_id, `${b.borrower} comes at ${time(b.starts)}`, `For ${yours}. If you can't, please tell us in the app now.`)];
    case 'handover_asked': return b.status !== 'held' ? [] : [
      to(b.borrower_id, `Do you have ${item} now?`, `Nobody typed the code. Please answer in the app by ${time(b.collect_by)}.`),
      to(b.owner_id, `Did you give ${item} to ${b.borrower}?`, `Nobody typed the code. Without an answer by ${time(b.collect_by)}, it is free again.`)];
    case 'says_gave': return [to(b.borrower_id, `${b.owner} says that you have ${item}`, 'Is this correct? Without an answer, the loan starts.')];
    case 'out': return event.note ? both(`The loan of ${item} has started`, `It comes back by ${time(b.ends)}.`) : [];
    case 'still_meeting': return both(`${sender} still wants to meet`, `The pickup is now by ${time(b.collect_by)}.${spot(b.meet)}`);
    case 'disputed': return [...both('A problem was reported', `An admin will look at ${item}.`), ...await toAdmins(pool, b.owner_id, 'A loan needs your decision')];
    case 'lost': return both('Problem settled', `${itsItem} was marked as lost.`);
    default: return [];
  }
}

// A plan asks everyone who is part of it, without names, because nobody said yes yet.
// The tag is the one of the booking, so the result replaces the question.
async function alertsForPlan(pool, event) {
  const { rows: moves } = await pool.query(
    `SELECT m.*, p.status, p.answer_by, p.booking_id AS target_id, b.borrower_id, lower(b.during) AS starts, upper(b.during) AS ends,
            i.owner_id, i.note AS item_note, b.note, b.place, ${ITEM_NAME} AS type
     FROM plans p JOIN plan_moves m ON m.plan_id = p.id JOIN bookings b ON b.id = m.booking_id JOIN items i ON i.id = m.to_item_id
     JOIN item_types t ON t.id = i.type_id
     WHERE p.id = $1 ORDER BY m.booking_id`, [event.plan_id]);
  return moves.flatMap((m) => {
    const to = (userId, title, body, more) => ({ userId, title, body, tag: `booking-${m.booking_id}`, ...more });
    const answer = `Please answer in the app by ${time(m.answer_by)}.`;
    const asks = [
      ...(m.borrower_yes !== null ? [] : [m.booking_id === m.target_id
        ? to(m.borrower_id, `We found another "${m.type}"`, `Someone else has one at the same time.${quote(m.item_note)} Is that OK? ${answer}`)
        : to(m.borrower_id, 'Can you help another student?', `Their item is late. If you take another "${m.type}" at the same time, they can have yours.${quote(m.item_note)} ${answer}`)]),
      ...(m.owner_yes !== null ? [] : [
        to(m.owner_id, `Can you lend your "${m.type}"?`, `From ${time(m.starts)} to ${time(m.ends)}.${spot(m.place)}${quote(m.note)} ${answer}`)])];
    if (event.what === 'plan_asked') return m.status === 'asking' ? asks : [];
    return [
      to(m.borrower_id, 'Nothing changes for now', `The other "${m.type}" did not work out.`, { silent: true }),
      to(m.owner_id, 'Not needed any more', `You can ignore the question about your "${m.type}".`, { silent: true }),
    ].filter((a) => a.userId !== event.actor_id);
  });
}

export async function alertsFor(pool, event) {
  if (event.plan_id) return alertsForPlan(pool, event);
  if (event.what === 'reported') return (await toAdmins(pool, event.actor_id, 'Someone sent a report')).filter((a) => a.userId !== event.actor_id);
  const alerts = [];
  if (event.booking_id) alerts.push(...await alertsForBooking(pool, event));
  if (event.ask_id && (!event.booking_id || ['accepted', 'offer_taken'].includes(event.what))) alerts.push(...await alertsForAsk(pool, event));
  return alerts;
}

// ---------- Sending ----------

// Two steps. First an event becomes one delivery for each phone, saved together with the tick on the event.
// Then every delivery is sent on its own, and tried again if it fails.
//
// Several servers can do this together. A server that takes a delivery has 30 seconds for it. If the server
// dies, another one takes over after that. So an alert can very rarely arrive twice, but it isn't lost.
// Twice does no harm: alerts with the same tag replace each other on the phone.
const LEASE_SECONDS = 30;
const RETRY_SECONDS = [5, 20, 60];
const AT_ONCE = 20;

async function prepareDeliveries(pool, onError) {
  const broken = [];
  for (;;) {
    let event;
    try {
      await transaction(pool, async (db) => {
        ({ rows: [event] } = await db.query(
          'SELECT * FROM events WHERE NOT alerted AND id <> ALL($1::int[]) ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED', [broken]));
        if (!event) return;
        for (const { userId, question = null, ...message } of await alertsFor(db, event))
          await db.query(
            `INSERT INTO deliveries (event_id, user_id, endpoint, question, message)
             SELECT $1, $2, endpoint, $3, $4 FROM push_subscriptions WHERE user_id = $2 ON CONFLICT DO NOTHING`,
            [event.id, userId, question, message]);
        await db.query('UPDATE events SET alerted = true WHERE id = $1', [event.id]);
      });
      if (!event) return;
    } catch (error) {
      onError(error);
      if (!event) return;
      broken.push(event.id);
    }
  }
}

// Taking a delivery moves its next try 30 seconds ahead, so nobody else takes it in the meantime.
const takeDeliveries = async (pool, limit) => (await pool.query(
  `UPDATE deliveries SET tries = tries + 1, next_try_at = now() + make_interval(secs => $2) WHERE id IN (
     SELECT id FROM deliveries WHERE state = 'pending' AND next_try_at <= now() ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING *`,
  [limit, LEASE_SECONDS])).rows;

async function deliver(pool, send, delivery) {
  // "tries" makes sure that a server that was too slow can't undo the work of the one that took over.
  const done = (state, wait = 0) => pool.query(
    'UPDATE deliveries SET state = $3, next_try_at = now() + make_interval(secs => $4) WHERE id = $1 AND tries = $2',
    [delivery.id, delivery.tries, state, wait]);

  // Not useful any more: the request is sorted, there is newer news about the same thing, someone else
  // uses this phone now, or it was the last try and the server died.
  const { rows: [phone] } = await pool.query(
    `SELECT s.keys FROM push_subscriptions s JOIN deliveries d ON d.endpoint = s.endpoint AND d.user_id = s.user_id
     WHERE d.id = $1 AND (d.question IS NULL OR EXISTS (
         SELECT 1 FROM pings p JOIN asks a ON a.id = p.ask_id
         WHERE p.ask_id = d.question AND p.user_id = d.user_id AND p.status = 'waiting' AND a.status = 'open'))
       AND NOT EXISTS (SELECT 1 FROM deliveries newer WHERE newer.endpoint = d.endpoint AND newer.id > d.id
         AND newer.message->>'tag' = d.message->>'tag')`, [delivery.id]);
  if (!phone) return done('dropped');
  if (delivery.tries > RETRY_SECONDS.length + 1) return done('failed');

  try {
    await send({ endpoint: delivery.endpoint, keys: phone.keys }, JSON.stringify(delivery.message));
  } catch ({ statusCode }) {
    // 404 and 410 mean the person turned alerts off or removed the app.
    if ([404, 410].includes(statusCode)) {
      await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [delivery.endpoint]);
      return done('dropped');
    }
    const temporary = !statusCode || statusCode === 429 || statusCode >= 500;
    const wait = RETRY_SECONDS[delivery.tries - 1];
    return temporary && wait ? done('pending', wait) : done('failed');
  }
  return done('sent');
}

// Each pass starts what is due and doesn't wait for it, so one slow phone can't hold up the rest.
export function alertSender(pool, send, onError = console.error) {
  const busy = new Set();
  return {
    async pass() {
      await prepareDeliveries(pool, onError);
      const free = AT_ONCE - busy.size;
      if (!free) return;
      for (const delivery of await takeDeliveries(pool, free)) {
        const sending = deliver(pool, send, delivery).catch(onError).finally(() => busy.delete(sending));
        busy.add(sending);
      }
    },
    finish: () => Promise.all(busy),
  };
}

// One pass that waits until everything is sent.
export async function sendDueAlerts(pool, send) {
  const sender = alertSender(pool, send);
  await sender.pass();
  await sender.finish();
}

// Sends one message straight away, for the test button. Returns how many of the person's phones got it.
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
