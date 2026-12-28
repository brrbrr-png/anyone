// A private PostgreSQL inside this project, so nobody needs to install a database.
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  return port;
}

export async function startLocalPostgres(databaseDir, flags = []) {
  if (existsSync(join(databaseDir, 'postmaster.pid'))) await stopOnWindows(databaseDir); // left over from a crash
  const port = await freePort();
  const postgres = new EmbeddedPostgres({
    databaseDir, port, user: 'postgres', password: 'local', persistent: true,
    initdbFlags: ['--no-sync', '--encoding=UTF8', '--locale=C'], postgresFlags: flags, onLog() {}, onError() {},
  });
  if (!existsSync(join(databaseDir, 'PG_VERSION'))) await postgres.initialise();
  await postgres.start();

  return { url: `postgres://postgres:local@127.0.0.1:${port}/postgres`, async stop() {
    if (process.platform === 'win32') await stopOnWindows(databaseDir);
    else await postgres.stop();
  } };
}

// On Windows the library force-kills PostgreSQL, which leaves its files locked. This asks it to stop properly.
async function stopOnWindows(databaseDir) {
  if (process.platform !== 'win32') return;
  const { pg_ctl } = await import('@embedded-postgres/windows-x64');
  spawnSync(pg_ctl, ['stop', '-D', databaseDir, '-m', 'fast', '-w'], { stdio: 'ignore' });
}
