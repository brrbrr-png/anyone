// Starts the live server. The settings come from .env or from the hosting service.
import { existsSync } from 'node:fs';
import { createPool } from './src/db.js';
import { start } from './src/start.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const app = await start(createPool(process.env.DATABASE_URL), process.env);
console.log(`Anyone? is running on port ${app.port}`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.stop());
