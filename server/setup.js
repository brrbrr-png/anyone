// Prepares a new, empty database. Run once: npm run setup -- "Block A" "Block B"
import { existsSync } from 'node:fs';
import { addItemTypes } from './db/sample-block.js';
import { applySchema, createPool } from './src/db.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const pool = createPool(process.env.DATABASE_URL);
await applySchema(pool);
await addItemTypes(pool);
for (const name of process.argv.slice(2)) await pool.query('INSERT INTO blocks (name) VALUES ($1)', [name]);
console.log(`Ready, with ${process.argv.length - 2} blocks.`);
await pool.end();
