// The web API. Each route checks what was sent, then calls one function that holds the real rules.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { adminOverview, adminRelease, allowPerson, answerSuggestion, blockPerson, correctGender, dismissReport, reportAsk, reportPerson, saveArea } from './admin.js';
import { removeSubscription, saveSubscription, sendAlert } from './alerts.js';
import { acceptAsk, answerOffer, cancelAsk, createAsk, declineAsk, keepAsk, openRequests, seeAsk, widenAsk } from './asks.js';
import { sendCode, signIn, signInWithPassword, signOut, userFromToken } from './auth.js';
import { answerHandover, answerPlace, bookAhead, cancelBooking, confirmBooking, gotItBack, handOver, helperFellThrough, reportProblem, saysReturned, sendMessage, settleBooking, stillMeeting, suggestPlace } from './bookings.js';
import { createDemo, makeDemoLate, prepareLateDemo, skipDemoTime } from './demo.js';
import { home } from './home.js';
import { addItem, bookableItems, changeItem, itemTypes, myItems, mySuggestions, removeItem, suggestType } from './items.js';
import { answerPlan } from './plans.js';
import { CODES_A_DAY, CODES_AN_HOUR, fail, GENDERS, MAX_SPOTS, RuleError } from './rules.js';

// ---------- Checking what was sent ----------

function whole(value, name) {
  const number = typeof value === 'string' && value ? Number(value) : value;
  return Number.isInteger(number) && number > 0 && number < 2 ** 31 ? number : fail('BAD_INPUT', `"${name}" is missing or not valid.`);
}

function text(value, name, max) {
  const clean = typeof value === 'string' ? value.trim() : '';
  return clean && clean.length <= max ? clean : fail('BAD_INPUT', `"${name}" is missing or too long.`);
}

const optional = (value, name, max) => (value == null || value === '' ? undefined : text(value, name, max));

// A description, a model and a meeting place. People type these, so each one has a limit.
const NOTE_MAX = 80;
const note = (body) => optional(body.note, 'description', NOTE_MAX);
const model = (body) => optional(body.model, 'model', 60);
const place = (body) => optional(body.place, 'meeting place', 60);

// The places where someone spends most of their time: a short list without doubles.
const spots = (list) => (Array.isArray(list) && list.length <= MAX_SPOTS ? [...new Set(list.map((spot) => text(spot, 'place', 60)))]
  : fail('BAD_INPUT', `Choose at most ${MAX_SPOTS} places.`));

const gender = (value) => (GENDERS.includes(value) ? value : fail('BAD_INPUT', 'Choose female or male.'));

const yesNo = (value, name) => (typeof value === 'boolean' ? value : fail('BAD_INPUT', `"${name}" must be true or false.`));

// The day someone is back, at most a year from now. null means that they are here.
function awayDate(value) {
  if (value === null) return null;
  const date = new Date(typeof value === 'string' ? value : NaN);
  return date > Date.now() && date < Date.now() + 366 * 86_400_000 ? date : fail('BAD_INPUT', 'Choose a day in the next year.');
}

const STATUS = { NOT_SIGNED_IN: 401, NOT_YOURS: 403, NOT_ASKED: 403, ADMIN_ONLY: 403, OWN_CASE: 403, DEMO_ONLY: 403, BLOCKED: 403, NOT_FOUND: 404, SLOW_DOWN: 429, TOO_SOON: 429 };
const statusOf = (code) => STATUS[code] ?? (code.startsWith('BAD_') ? 400 : 409);

// Limits how often one address can do something. The limits are generous, because everyone
// on the same Wi-Fi shares one address. Kept in memory, so a restart starts the count again.
function limitVisits(max, hours, comeBack) {
  const visits = new Map();
  setInterval(() => visits.clear(), hours * 3_600_000).unref();
  return (req, res, next) => {
    const count = (visits.get(req.ip) ?? 0) + 1;
    visits.set(req.ip, count);
    if (count > max) fail('SLOW_DOWN', `Too many tries. Please come back ${comeBack}.`);
    next();
  };
}
const limitPerHour = (max) => limitVisits(max, 1, 'in an hour');
const limitPerDay = (max) => limitVisits(max, 24, 'tomorrow');

// ---------- Routes ----------

export function createApi(pool, settings) {
  const { secret, sendPush, vapidPublicKey, websiteFolder } = settings;
  const app = express();
  // Render puts three proxies in front of us. With a smaller number, req.ip is the address of a proxy, and
  // then all visitors share one limit. With a bigger number, a visitor can invent an address.
  app.set('trust proxy', 3);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'" });
    next();
  });

  const api = express.Router();
  api.use(express.json({ limit: '10kb' }));
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); req.body ??= {}; next(); });

  api.get('/health', async (req, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });
  // The hour comes first, so a try that it refuses does not use up the day.
  api.post('/login/code', limitPerHour(CODES_AN_HOUR), limitPerDay(CODES_A_DAY), async (req, res) => { await sendCode(pool, settings, req.body); res.json({ sent: true }); });
  api.post('/login', limitPerHour(600), async (req, res) => {
    const { email, code, password, name, room, blockId, areaId } = req.body;
    res.json(await signIn(pool, settings, { email, code: text(code, 'code', 6), password, name: optional(name, 'name', 40), gender: req.body.gender == null ? undefined : gender(req.body.gender),
      room: optional(room, 'room', 10), spots: spots(req.body.spots ?? []), blockId: blockId == null ? undefined : whole(blockId, 'block'), areaId: areaId == null ? null : whole(areaId, 'place') }));
  });
  api.post('/login/password', limitPerHour(600), async (req, res) => {
    const { email, password } = req.body;
    res.json(await signInWithPassword(pool, settings, { email, password: typeof password === 'string' ? password.slice(0, 200) : '' }));
  });
  api.post('/demo', limitPerHour(100), async (req, res) => res.json(await createDemo(pool)));

  // Everything below needs a signed-in person.
  api.use(async (req, res, next) => {
    req.token = req.get('authorization')?.replace(/^Bearer /, '');
    req.user = await userFromToken(pool, req.token);
    next();
  });
  const id = (req) => whole(req.params.id, 'id');
  // Where to look, or where someone lives. It must be a place on their own campus, and not a hostel for the other gender.
  const area = async (user, areaId) => {
    if (areaId == null) return null;
    const { rowCount } = await pool.query('SELECT 1 FROM areas WHERE id = $1 AND block_id = $2 AND (gender IS NULL OR gender = $3)', [whole(areaId, 'place'), user.block_id, user.gender]);
    return rowCount ? areaId : fail('BAD_INPUT', 'Choose a place from the list.');
  };

  // Runs an action, then answers with its result.
  const act = (action) => async (req, res) => res.json((await action(req, req.user.id)) ?? { ok: true });

  api.post('/logout', act(async (req) => { await signOut(pool, req.token); }));
  // The phone reads this with fetch, because EventSource can't send the sign-in token.
  api.get('/live', (req, res) => settings.live.open(req.user.id, res));
  api.get('/home', act((req) => home(pool, secret, req.user)));
  api.patch('/me', act(async (req, userId) => {
    const { quiet = req.user.quiet, discreetHelper = req.user.discreet_helper, awayUntil, areaId } = req.body;
    const newGender = req.body.gender === undefined ? req.user.gender : gender(req.body.gender);
    // People answer this once. Otherwise anyone could switch, and see the private items and hostels of the others.
    if (req.user.gender && newGender !== req.user.gender) fail('GENDER_SET', 'Only an admin can change this. Please ask one.');
    const livesIn = areaId === undefined ? req.user.area_id : await area({ ...req.user, gender: newGender }, areaId);
    // An older account gets the question later, so it may already have a hostel for the other gender.
    await pool.query(`UPDATE users SET quiet = $2, discreet_helper = $3, away_until = $4, spots = $5, gender = COALESCE(gender, $7),
        area_id = (SELECT id FROM areas WHERE id = $6 AND (gender IS NULL OR gender = COALESCE(users.gender, $7))) WHERE id = $1`,
      [userId, yesNo(quiet, 'quiet'), yesNo(discreetHelper, 'discreetHelper'), awayUntil === undefined ? req.user.away_until : awayDate(awayUntil),
        spots(req.body.spots ?? req.user.spots), livesIn, newGender]);
  }));

  api.get('/item-types', act((req) => itemTypes(pool, req.user)));
  api.get('/item-types/suggestions', act((req, userId) => mySuggestions(pool, userId)));
  api.post('/item-types/suggestions', act((req) => suggestType(pool, req.user, {
    name: text(req.body.name, 'name', 40), group: text(req.body.group, 'group', 20), sure: yesNo(req.body.sure ?? false, 'sure') })));
  api.get('/items', act((req, userId) => myItems(pool, userId)));
  api.post('/items', act((req, userId) => addItem(pool, userId, { typeId: whole(req.body.typeId, 'item'),
    model: model(req.body), note: note(req.body), bookable: yesNo(req.body.bookable ?? false, 'bookable'), giveaway: yesNo(req.body.giveaway ?? false, 'giveaway') })));
  api.patch('/items/:id', act((req, userId) => {
    const { bookable, model, note, giveaway } = req.body;
    if (bookable === undefined && giveaway === undefined && model === undefined && note === undefined) fail('BAD_INPUT', 'Nothing to change.');
    return changeItem(pool, userId, { itemId: id(req), bookable: bookable === undefined ? undefined : yesNo(bookable, 'bookable'),
      giveaway: giveaway === undefined ? undefined : yesNo(giveaway, 'giveaway'),
      model: model === undefined ? undefined : optional(model, 'model', 60) ?? '',
      note: note === undefined ? undefined : optional(note, 'description', NOTE_MAX) ?? '' });
  }));
  api.delete('/items/:id', act((req, userId) => removeItem(pool, userId, id(req))));
  api.get('/bookable', act((req) => bookableItems(pool, req.user)));

  api.post('/asks', act(async (req, userId) => {
    const typeId = whole(req.body.typeId, 'item'), minutes = whole(req.body.minutes ?? 120, 'minutes');
    if (minutes < 5 || minutes > 720) fail('BAD_TIME', 'Choose between 5 minutes and 12 hours.');
    if (!(await itemTypes(pool, req.user)).some((t) => t.id === typeId)) fail('BAD_INPUT', 'Choose an item from the list.');
    const { id: askId, status, asked } = await createAsk(pool, userId, { typeId, minutes, model: model(req.body), note: note(req.body), place: place(req.body), area: await area(req.user, req.body.areaId) });
    return { id: askId, status, asked: asked.length }; // how many, never who
  }));
  api.post('/asks/:id/accept', act(async (req, userId) => {
    const { accepted, offered, reason, bookingId } = await acceptAsk(pool, { askId: id(req), userId, place: place(req.body) });
    return { accepted, offered, reason, bookingId };
  }));
  api.get('/open-requests', act((req) => openRequests(pool, req.user)));
  api.get('/asks/:id', act((req, userId) => seeAsk(pool, { askId: id(req), userId })));
  api.post('/asks/:id/keep', act((req, userId) => keepAsk(pool, { askId: id(req), userId })));
  api.post('/asks/:id/widen', act((req, userId) => widenAsk(pool, { askId: id(req), userId })));
  api.post('/asks/:id/offer', act((req, userId) => answerOffer(pool, {
    askId: id(req), userId, helperId: whole(req.body.helperId, 'person'), yes: yesNo(req.body.yes, 'yes') })));
  api.post('/asks/:id/decline', act((req, userId) => declineAsk(pool, { askId: id(req), userId })));
  api.post('/asks/:id/report', act((req, userId) => reportAsk(pool, { askId: id(req), reporterId: userId, reason: text(req.body.reason, 'reason', 500) })));
  api.post('/asks/:id/cancel', act(async (req, userId) => { await cancelAsk(pool, { askId: id(req), userId }); }));

  api.post('/bookings', act(async (req, userId) => bookAhead(pool, userId, {
    ...(req.body.typeId == null ? { itemId: whole(req.body.itemId, 'item') }
      : { typeId: whole(req.body.typeId, 'item'), model: model(req.body) }),
    note: note(req.body), place: place(req.body), area: await area(req.user, req.body.areaId),
    from: text(req.body.from, 'from', 40), to: text(req.body.to, 'to', 40) })));
  api.post('/bookings/:id/confirm', act((req, userId) => confirmBooking(pool, { bookingId: id(req), userId, place: place(req.body) })));
  api.post('/plans/:id/answer', act((req, userId) => answerPlan(pool, {
    planId: id(req), bookingId: whole(req.body.bookingId, 'booking'), userId, yes: yesNo(req.body.yes, 'yes') })));
  api.post('/bookings/:id/cancel', act((req, userId) => cancelBooking(pool, { bookingId: id(req), userId })));
  api.post('/bookings/:id/fell-through', act((req, userId) => helperFellThrough(pool, { bookingId: id(req), userId })));
  api.post('/bookings/:id/message', act((req, userId) => sendMessage(pool, { bookingId: id(req), userId,
    ...(req.body.kind == null ? { text: text(req.body.text, 'message', 300) } : { kind: text(req.body.kind, 'message', 20) }) })));
  api.post('/bookings/:id/place', act((req, userId) => suggestPlace(pool, { bookingId: id(req), userId, place: text(req.body.place, 'meeting place', 60) })));
  api.post('/bookings/:id/place/answer', act((req, userId) => answerPlace(pool, {
    bookingId: id(req), userId, place: text(req.body.place, 'meeting place', 60), yes: yesNo(req.body.yes, 'yes') })));
  api.post('/bookings/:id/handed-over', act((req, userId) => answerHandover(pool, { bookingId: id(req), userId, yes: yesNo(req.body.yes, 'yes') })));
  api.post('/bookings/:id/still-meeting', act((req, userId) => stillMeeting(pool, { bookingId: id(req), userId })));
  api.post('/bookings/:id/hand-over', act((req, userId) => handOver(pool, secret, { bookingId: id(req), userId, code: text(req.body.code, 'code', 4) })));
  api.post('/bookings/:id/returned', act((req, userId) => gotItBack(pool, { bookingId: id(req), userId })));
  api.post('/bookings/:id/says-returned', act((req, userId) => saysReturned(pool, { bookingId: id(req), userId })));
  api.post('/bookings/:id/problem', act((req, userId) => reportProblem(pool, { bookingId: id(req), userId, note: text(req.body.note, 'note', 300) })));

  api.get('/push/key', act(() => ({ key: vapidPublicKey ?? null })));
  api.post('/push', act((req, userId) => saveSubscription(pool, userId, req.body)));
  api.delete('/push', act(async (req, userId) => { await removeSubscription(pool, userId, text(req.body.endpoint, 'endpoint', 1000)); }));
  api.post('/push/test', limitPerHour(300), act(async (req, userId) => {
    if (!sendPush) fail('NO_ALERTS', 'Alerts are not switched on for this server.');
    return { phones: await sendAlert(pool, sendPush, { userId, tag: `test-${Date.now()}`, title: 'Alerts are working', body: 'We will tell you when someone needs something.' }) };
  }));

  api.post('/demo/bookings', act((req) => prepareLateDemo(pool, req.user)));
  api.post('/demo/skip', act((req) => skipDemoTime(pool, req.user)));
  api.post('/demo/late', act((req) => makeDemoLate(pool, req.user)));

  api.post('/reports', act((req, userId) => reportPerson(pool, { reporterId: userId, reportedId: whole(req.body.personId, 'person'), reason: text(req.body.reason, 'reason', 500) })));
  api.get('/admin', act((req, adminId) => adminOverview(pool, adminId)));
  api.post('/admin/reports/:id/dismiss', act((req, adminId) => dismissReport(pool, { reportId: id(req), adminId })));
  api.post('/admin/people/:id/block', act((req, adminId) => blockPerson(pool, { userId: id(req), adminId })));
  api.post('/admin/people/:id/allow', act((req, adminId) => allowPerson(pool, { userId: id(req), adminId })));
  api.post('/admin/gender', act((req, adminId) => correctGender(pool, { adminId, email: text(req.body.email, 'email', 100), gender: gender(req.body.gender) })));
  api.post('/admin/bookings/:id/release', act((req, adminId) => adminRelease(pool, { bookingId: id(req), adminId, note: text(req.body.note, 'note', 300) })));
  api.post('/admin/bookings/:id/settle', act((req, adminId) => settleBooking(pool, { bookingId: id(req), adminId, outcome: req.body.outcome, note: text(req.body.note, 'note', 300) })));

  api.post('/admin/suggestions/:id', act((req, adminId) => {
    const add = yesNo(req.body.add, 'add');
    return answerSuggestion(pool, { suggestionId: id(req), adminId, add, ...(add && { name: text(req.body.name, 'name', 40), group: text(req.body.group, 'group', 20) }) });
  }));
  api.post('/admin/areas', act((req, adminId) => saveArea(pool, { adminId, name: text(req.body.name, 'name', 40), gender: req.body.gender == null ? null : gender(req.body.gender) })));
  api.patch('/admin/areas/:id', act((req, adminId) => saveArea(pool, { areaId: id(req), adminId, name: text(req.body.name, 'name', 40) })));
  api.delete('/admin/areas/:id', act((req, adminId) => saveArea(pool, { areaId: id(req), adminId, name: '' })));

  api.use(() => fail('NOT_FOUND', 'This page does not exist.'));
  app.use('/api', api);

  // One server for both, so there is one link to share. Unknown pages open the website, which shows the right screen.
  if (websiteFolder && existsSync(websiteFolder)) {
    app.use(express.static(websiteFolder));
    app.get('/{*page}', (req, res) => res.sendFile(join(websiteFolder, 'index.html')));
  }

  app.use((error, req, res, next) => {
    if (error instanceof RuleError) return res.status(statusOf(error.code)).json({ error: error.code, message: error.message, ...error.details });
    if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ error: 'BAD_INPUT', message: 'We could not read that request.' });
    console.error(error);
    res.status(500).json({ error: 'SERVER_ERROR', message: 'Something went wrong on our side. Please try again.' });
  });
  return app;
}
