// The address bar decides which screen is open, so Back, reload, and links from alerts work.
import { useSyncExternalStore } from 'react';

// The demo shows several phones next to each other. Each one lives under its own address, such as /phone/2/activity.
export const PHONE = location.pathname.match(/^\/phone\/(\d)(?=\/|$)/)?.[1] ?? null;
const BASE = PHONE ? `/phone/${PHONE}` : '';

const listeners = new Set();
const tell = () => listeners.forEach((listener) => listener());
addEventListener('popstate', tell);

const read = () => location.pathname.slice(BASE.length) || '/';
export const usePath = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, read);

export function go(path, { replace = false } = {}) {
  if (path === read()) return;
  // A demo phone never adds steps to the Back button of the page around it.
  history[replace || PHONE ? 'replaceState' : 'pushState'](null, '', BASE + path);
  tell();
}
