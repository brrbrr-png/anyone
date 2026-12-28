// Live updates. Every open phone keeps one connection to one of our servers. When something changes,
// PostgreSQL tells all servers (see db/live.sql), and each server tells its own phones to look again.
// We send only that signal. The phone then asks /api/home, so there is one place that decides who sees what.
import pg from 'pg';

const RECONNECT_MS = 1000;
const HEARTBEAT_MS = 25_000; // keeps proxies from closing a quiet connection
const MAX_PER_PERSON = 5;    // open tabs and phones

export function startLive(pool, onError = console.error) {
  const phones = new Map(); // user id -> their open connections, oldest first
  let db, timer, stopped = false;

  const tell = (connections = []) => { for (const res of connections) res.write('data: changed\n\n'); };
  const everyone = () => [...phones.values()].flatMap((connections) => [...connections]);

  // LISTEN needs a connection of its own, because the pool lends its connections to others.
  async function connect() {
    const client = db = new pg.Client(pool.options);
    let lost = false;
    const reconnect = (error) => {
      if (lost || stopped) return;
      lost = true;
      onError(error);
      client.end().catch(() => {});
      timer = setTimeout(connect, RECONNECT_MS);
    };
    client.on('error', reconnect);
    client.on('end', () => reconnect(new Error('The live connection to the database was closed')));
    client.on('notification', ({ payload }) => { for (const id of payload.split(',')) tell(phones.get(Number(id))); });
    try {
      await client.connect();
      await client.query('LISTEN changes');
      tell(everyone()); // they may have missed something while we were away
    } catch (error) {
      reconnect(error);
    }
  }

  const heartbeat = setInterval(() => { for (const res of everyone()) res.write(': still here\n\n'); }, HEARTBEAT_MS);
  const ready = connect();

  return {
    ready,
    open(userId, res) {
      res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' }); // some proxies would hold it back
      res.write(': hello\n\n');
      const mine = phones.get(userId) ?? new Set();
      phones.set(userId, mine.add(res));
      if (mine.size > MAX_PER_PERSON) mine.values().next().value.end();
      res.on('close', () => {
        mine.delete(res);
        if (!mine.size && phones.get(userId) === mine) phones.delete(userId);
      });
    },
    async stop() {
      stopped = true;
      clearInterval(heartbeat);
      clearTimeout(timer);
      for (const res of everyone()) res.end();
      await db.end().catch(() => {});
    },
  };
}
