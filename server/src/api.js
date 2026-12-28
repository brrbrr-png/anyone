// The web API. Each route checks what was sent, then calls one function that holds the real rules.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { adminOverview, adminRelease, allowPerson, blockPerson, dismissReport, reportAsk, reportPerson } from './admin.js';
import { removeSubscription, saveSubscription, sendAlert } from './alerts.js';
import { acceptAsk, cancelAsk, createAsk, declineAsk } from './asks.js';
import { sendCode, signIn, signOut, userFromToken } from './auth.js';
import { bookAhead, cancelBooking, confirmBooking, gotItBack, handOver, helperFellThrough, reportProblem, saysReturned, settleBooking } from './bookings.js';
import { createDemo, makeDemoLate, prepareLateDemo } from './demo.js';
import { home } from './home.js';
import { addItem, bookableItems, changeItem, itemTypes, myItems, removeItem } from './items.js';
import { answerPlan } from './plans.js';
import { fail, RuleError } from './rules.js';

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

const yesNo = (value, name) => (typeof value === 'boolean' ? value : fail('BAD_INPUT', `"${name}" must be true or false.`));

// The day someone is back, at most a year from now. null means that they are here.
function awayDate(value) {
  if (value === null) return null;
  const date = new Date(typeof value === 'string' ? value : NaN);
  return date > Date.now() && date < Date.now() + 366 * 86_400_000 ? date : fail('BAD_INPUT', 'Choose a day in the next year.');
}

const STATUS = { NOT_SIGNED_IN: 401, NOT_YOURS: 403, NOT_ASKED: 403, ADMIN_ONLY: 403, DEMO_ONLY: 403, BLOCKED: 403, NOT_FOUND: 404, SLOW_DOWN: 429, TOO_SOON: 429 };
const statusOf = (code) => STATUS[code] ?? (code.startsWith('BAD_') ? 400 : 409);

// Limits how often one address can do something in an hour. The limits are generous, because everyone
// on the same Wi-Fi shares one address. Kept in memory, because losing it in a restart does no harm.
function limitPerHour(max) {
  const visits = new Map();
  setInterval(() => visits.clear(), 3_600_000).unref();
  return (req, res, next) => {
    const count = (visits.get(req.ip) ?? 0) + 1;
    visits.set(req.ip, count);
    if (count > max) fail('SLOW_DOWN', 'Too many tries. Please come back in an hour.');
    next();
  };
}

// ---------- Routes ----------

export function createApi(pool, settings) {
  const { secret, sendPush, vapidPublicKey, websiteFolder } = settings;
  const app = express();
  app.set('trust proxy', 1); // one proxy (the one that adds HTTPS) stands in front of us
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
  api.post('/login/code', limitPerHour(300), async (req, res) => { await sendCode(pool, settings, req.body); res.json({ sent: true }); });
  api.post('/login', limitPerHour(600), async (req, res) => {
    const { email, code, name, room, blockId } = req.body;
    res.json(await signIn(pool, settings, { email, code: text(code, 'code', 6), name: optional(name, 'name', 40),
      room: optional(room, 'room', 10), place: place(req.body), blockId: blockId == null ? undefined : whole(blockId, 'block') }));
  });
  api.post('/demo', limitPerHour(100), async (req, res) => res.json(await createDemo(pool)));

  // Everything below needs a signed-in person.
  api.use(async (req, res, next) => {
    req.token = req.get('authorization')?.replace(/^Bearer /, '');
    req.user = await userFromToken(pool, req.token);
    next();
  });
  const id = (req) => whole(req.params.id, 'id');
  // Runs an action, then answers with its result.
  const act = (action) => async (req, res) => res.json((await action(req, req.user.id)) ?? { ok: true });

  api.post('/logout', act(async (req) => { await signOut(pool, req.token); }));
  // The phone reads this with fetch, because EventSource can't send the sign-in token.
  api.get('/live', (req, res) => settings.live.open(req.user.id, res));
  api.get('/home', act((req) => home(pool, secret, req.user)));
  api.patch('/me', act(async (req, userId) => {
    const { quiet = req.user.quiet, discreetHelper = req.user.discreet_helper, awayUntil } = req.body;
    await pool.query('UPDATE users SET quiet = $2, discreet_helper = $3, away_until = $4, place = $5 WHERE id = $1',
      [userId, yesNo(quiet, 'quiet'), yesNo(discreetHelper, 'discreetHelper'), awayUntil === undefined ? req.user.away_until : awayDate(awayUntil),
        place(req.body) ?? req.user.place]);
  }));

  api.get('/item-types', act(() => itemTypes(pool)));
  api.get('/items', act((req, userId) => myItems(pool, userId)));
  api.post('/items', act((req, userId) => addItem(pool, userId, { typeId: whole(req.body.typeId, 'item'),
    model: model(req.body), note: note(req.body), bookable: yesNo(req.body.bookable ?? false, 'bookable') })));
  api.patch('/items/:id', act((req, userId) => {
    const { bookable, model, note } = req.body;
    if (bookable === undefined && model === undefined && note === undefined) fail('BAD_INPUT', 'Nothing to change.');
    return changeItem(pool, userId, { itemId: id(req), bookable: bookable === undefined ? undefined : yesNo(bookable, 'bookable'),
      model: model === undefined ? undefined : optional(model, 'model', 60) ?? '',
      note: note === undefined ? undefined : optional(note, 'description', NOTE_MAX) ?? '' });
  }));
  api.delete('/items/:id', act((req, userId) => removeItem(pool, userId, id(req))));
  api.get('/bookable', act((req) => bookableItems(pool, req.user)));

  api.post('/asks', act(async (req, userId) => {
    const typeId = whole(req.body.typeId, 'item'), minutes = whole(req.body.minutes ?? 120, 'minutes');
    if (minutes < 5 || minutes > 720) fail('BAD_TIME', 'Choose between 5 minutes and 12 hours.');
    if (!(await itemTypes(pool)).some((t) => t.id === typeId)) fail('BAD_INPUT', 'Choose an item from the list.');
    const { id: askId, status, asked } = await createAsk(pool, userId, { typeId, minutes, model: model(req.body), note: note(req.body), place: place(req.body) });
    return { id: askId, status, asked: asked.length }; // how many, never who
  }));
  api.post('/asks/:id/accept', act(async (req, userId) => {
    const { accepted, message, bookingId } = await acceptAsk(pool, { askId: id(req), userId, place: place(req.body) });
    return { accepted, message, bookingId };
  }));
  api.post('/asks/:id/decline', act((req, userId) => declineAsk(pool, { askId: id(req), userId })));
  api.post('/asks/:id/report', act((req, userId) => reportAsk(pool, { askId: id(req), reporterId: userId, reason: text(req.body.reason, 'reason', 500) })));
  api.post('/asks/:id/cancel', act(async (req, userId) => { await cancelAsk(pool, { askId: id(req), userId }); }));

  api.post('/bookings', act((req, userId) => bookAhead(pool, userId, {
    ...(req.body.typeId == null ? { itemId: whole(req.body.itemId, 'item') }
      : { typeId: whole(req.body.typeId, 'item'), model: model(req.body) }),
    note: note(req.body), place: place(req.body),
    from: text(req.body.from, 'from', 40), to: text(req.body.to, 'to', 40) })));
  api.post('/bookings/:id/confirm', act((req, userId) => confirmBooking(pool, { bookingId: id(req), userId, place: place(req.body) })));
  api.post('/plans/:id/answer', act((req, userId) => answerPlan(pool, {
    planId: id(req), bookingId: whole(req.body.bookingId, 'booking'), userId, yes: yesNo(req.body.yes, 'yes') })));
  api.post('/bookings/:id/cancel', act((req, userId) => cancelBooking(pool, { bookingId: id(req), userId })));
  api.post('/bookings/:id/fell-through', act((req, userId) => helperFellThrough(pool, { bookingId: id(req), userId })));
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
  api.post('/demo/late', act((req) => makeDemoLate(pool, req.user)));

  api.post('/reports', act((req, userId) => reportPerson(pool, { reporterId: userId, reportedId: whole(req.body.personId, 'person'), reason: text(req.body.reason, 'reason', 500) })));
  api.get('/admin', act((req, adminId) => adminOverview(pool, adminId)));
  api.post('/admin/reports/:id/dismiss', act((req, adminId) => dismissReport(pool, { reportId: id(req), adminId })));
  api.post('/admin/people/:id/block', act((req, adminId) => blockPerson(pool, { userId: id(req), adminId })));
  api.post('/admin/people/:id/allow', act((req, adminId) => allowPerson(pool, { userId: id(req), adminId })));
  api.post('/admin/bookings/:id/release', act((req, adminId) => adminRelease(pool, { bookingId: id(req), adminId, note: text(req.body.note, 'note', 300) })));
  api.post('/admin/bookings/:id/settle', act((req, adminId) => settleBooking(pool, { bookingId: id(req), adminId, outcome: req.body.outcome, note: text(req.body.note, 'note', 300) })));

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
