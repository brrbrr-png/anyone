// Runs all the tests against one private PostgreSQL, so nobody needs to install a database.
// Usage: npm test, or npm test -- test/asks.test.js for one file.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const { port } = probe.address();
probe.close();

const databaseDir = mkdtempSync(join(tmpdir(), 'anyone-'));
const postgres = new EmbeddedPostgres({
  databaseDir, port, user: 'postgres', password: 'test', persistent: true,
  initdbFlags: ['--no-sync', '--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'fsync=off', '-c', 'max_connections=200'], onLog() {}, onError() {},
});

try {
  await postgres.initialise();
  await postgres.start();
  const tests = spawn(process.execPath, ['--test', ...process.argv.slice(2)], {
    stdio: 'inherit', env: { ...process.env, TEST_DATABASE_URL: `postgres://postgres:test@127.0.0.1:${port}/postgres` },
  });
  [process.exitCode] = await once(tests, 'exit');
  process.exitCode ??= 1;
} finally {
  await stopCleanly();
  rmSync(databaseDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

// On Windows the library force-kills PostgreSQL, which leaves its files locked. Ask it to stop properly first.
async function stopCleanly() {
  if (process.platform === 'win32') {
    const { pg_ctl } = await import('@embedded-postgres/windows-x64');
    spawnSync(pg_ctl, ['stop', '-D', databaseDir, '-m', 'fast', '-w'], { stdio: 'ignore' });
  } else {
    await postgres.stop();
  }
}
