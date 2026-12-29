// Puts everything together: the API, the worker that watches the clock, and the alerts.
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import * as webpush from 'web-push';
import { alertSender } from './alerts.js';
import { addHostels } from '../db/hostels.js';
import { addAllItemTypes } from '../db/item-types.js';
import { createApi } from './api.js';
import { upgradeSchema } from './db.js';
import { startLive } from './live.js';
import { repeat, tick } from './worker.js';

const list = (value) => (value ?? '').split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);

function emailSender(env) {
  if (!env.SMTP_URL) {
    if (env.NODE_ENV === 'production') return async () => { throw new Error('SMTP_URL is not set'); };
    return async (email, code) => console.log(`Sign-in code for ${email}: ${code}`); // only while developing
  }
  const mail = nodemailer.createTransport(env.SMTP_URL);
  return (to, code) => mail.sendMail({ from: env.EMAIL_FROM, to, subject: `${code} is your Anyone? code`,
    text: `Your code is ${code}. It works for 10 minutes. Then you choose a password.\n\nIf you didn't ask for it, ignore this email.` });
}

function pushSender(env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  webpush.setVapidDetails(env.VAPID_CONTACT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  // An alert that can't be delivered within 10 minutes is no longer useful.
  return (phone, message) => webpush.sendNotification(phone, message, { TTL: 600, urgency: 'high', timeout: 10_000 });
}

export async function start(pool, env) {
  if (!env.APP_SECRET || env.APP_SECRET.length < 16) throw new Error('APP_SECRET must be at least 16 characters. See .env.example');
  const sendPush = pushSender(env);
  if (!sendPush) console.warn('Phone alerts are off, because the VAPID keys are not set.');

  await upgradeSchema(pool);
  await addAllItemTypes(pool);
  await addHostels(pool);
  const live = startLive(pool);
  await live.ready;
  const app = createApi(pool, {
    live,
    secret: env.APP_SECRET, domains: list(env.COLLEGE_DOMAINS), adminEmails: list(env.ADMIN_EMAILS),
    sendEmail: emailSender(env), sendPush, vapidPublicKey: env.VAPID_PUBLIC_KEY,
    websiteFolder: fileURLToPath(new URL('../../web/dist', import.meta.url)),
  });
  const server = app.listen(env.PORT ?? 3000);
  await once(server, 'listening');
  const stopWorker = repeat(() => tick(pool));
  const sender = alertSender(pool, sendPush ?? (async () => {}));
  const stopAlerts = repeat(() => sender.pass());

  return { port: server.address().port, async stop() {
    server.close();
    server.closeAllConnections();
    await Promise.all([stopWorker(), stopAlerts(), live.stop()]);
    await sender.finish();
    await pool.end();
  } };
}
