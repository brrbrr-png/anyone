// Runs the whole server on your own computer: npm run dev
// It keeps its own database in the .data folder. Delete that folder to start again.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as webpush from 'web-push';
import { startLocalPostgres } from './db/local-postgres.js';
import { addItemTypes } from './db/sample-block.js';
import { applySchema, createPool } from './src/db.js';
import { start } from './src/start.js';

if (existsSync('.env')) process.loadEnvFile('.env');
console.log('Starting. The first time takes about half a minute.');
const postgres = await startLocalPostgres(fileURLToPath(new URL('.data', import.meta.url)));
const pool = createPool(postgres.url);
const { rows: [{ ready }] } = await pool.query(`SELECT to_regclass('blocks') IS NOT NULL AS ready`);
if (!ready) {
  await applySchema(pool);
  await addItemTypes(pool);
  await pool.query(`INSERT INTO blocks (name) VALUES ('Block A'), ('Block B')`);
}
const { publicKey, privateKey } = webpush.generateVAPIDKeys();
const app = await start(pool, { APP_SECRET: 'only-for-development', COLLEGE_DOMAINS: 'college.edu', ADMIN_EMAILS: 'admin@college.edu',
  VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_CONTACT: 'mailto:dev@college.edu', PORT: process.env.PORT });
console.log(`Ready on http://localhost:${app.port}\nSign in with any @college.edu email. The code is printed here.`);

let stopping;
const stop = () => (stopping ??= app.stop().then(() => postgres.stop()).then(() => process.exit()));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
