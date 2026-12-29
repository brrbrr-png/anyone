// Runs all the tests against one private PostgreSQL.
// Usage: npm test, or npm test -- test/asks.test.js for one file.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalPostgres } from '../db/local-postgres.js';

const databaseDir = mkdtempSync(join(tmpdir(), 'anyone-'));
let postgres;
try {
  postgres = await startLocalPostgres(databaseDir, ['-c', 'fsync=off', '-c', 'max_connections=300']);
  const tests = spawn(process.execPath, ['--test', '--test-concurrency=4', ...(process.argv.length > 2 ? process.argv.slice(2) : ['test/*.test.js'])],
    { stdio: 'inherit', env: { ...process.env, TEST_DATABASE_URL: postgres.url } });
  const [code] = await once(tests, 'exit');
  process.exitCode = code ?? 1;
} finally {
  await postgres?.stop();
  rmSync(databaseDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
