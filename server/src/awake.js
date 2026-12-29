// Keeps a free Render site awake. Render stops a free site after 15 minutes without a visit, and then
// our timers and alerts stop too. So the server visits its own public address every 10 minutes.
const EVERY = 10 * 60_000;

export function keepAwake(address, every = EVERY) {
  if (!address) return; // not on Render
  const visit = () => fetch(new URL('/api/health', address), { signal: AbortSignal.timeout(30_000) })
    .then((answer) => answer.text())
    .catch((error) => console.error('The visit that keeps the site awake failed:', error.message));
  return setInterval(visit, every).unref();
}
