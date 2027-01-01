// The data that every screen shares. The server tells us when something changed, and then we ask for everything again.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { call, listen } from './api.js';
import { PHONE } from './router.js';

const Data = createContext(null);
export const useData = () => useContext(Data);

// We also ask on a timer, in case the live connection fails without telling us. The admin's phone in the demo only uses
// the timer: a browser keeps at most 6 connections to a server over HTTP/1.1, and the other four phones need one each.
const LIVE = PHONE !== '9',
  SAFETY_CHECK = LIVE ? 20_000 : 3000;

export function DataProvider({ token, onSignedOut, children }) {
  const [home, setHome] = useState(null);
  const [types, setTypes] = useState(null);
  const [problem, setProblem] = useState('');
  const newest = useRef(0),
    running = useRef(null);

  // Calls the server as this person. If the sign-in has ended, it goes back to the sign-in screen.
  const send = useCallback(
    async (method, path, body) => {
      try {
        return await call(method, path, { token, body });
      } catch (error) {
        if (error.code === 'NOT_SIGNED_IN') onSignedOut();
        throw error;
      }
    },
    [token, onSignedOut],
  );

  // Two of these can run at once. Only the newest answer counts, and the older one waits for it. Otherwise a screen
  // could open with old data, for example "Asking 3 people" before we know about the request.
  const refresh = useCallback(() => {
    const mine = ++newest.current;
    const work = async () => {
      try {
        const answer = await send('GET', '/home');
        if (mine !== newest.current) return running.current;
        setHome(answer);
        setProblem('');
      } catch (error) {
        if (mine !== newest.current) return running.current;
        setProblem(error.message);
      }
    };
    return (running.current = work());
  }, [send]);

  useEffect(() => {
    const stop = new AbortController();
    refresh();
    if (LIVE) listen(token, refresh, stop.signal);
    const timer = setInterval(refresh, SAFETY_CHECK);
    const seen = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', seen);
    return () => {
      stop.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [token, refresh]);

  // The admin can add an item at any time, so the screens with a list ask again.
  const loadTypes = useCallback(() => {
    send('GET', '/item-types')
      .then(setTypes)
      .catch(() => {});
  }, [send]);
  useEffect(() => {
    if (!types && home) loadTypes();
  }, [types, home, loadTypes]);

  // Changes something, and then shows the new state.
  const act = useCallback(
    async (method, path, body) => {
      try {
        return await send(method, path, body);
      } finally {
        await refresh();
      }
    },
    [send, refresh],
  );

  const value = useMemo(
    () => ({ home, types, loadTypes, problem, send, act, refresh, token, onSignedOut }),
    [home, types, loadTypes, problem, send, act, refresh, token, onSignedOut],
  );
  return <Data value={value}>{children}</Data>;
}

// Runs one action at a time, and keeps what went wrong. Two quick taps never send two requests.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const working = useRef(false);
  const run = useCallback(async (action) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setProblem(null);
    try {
      return await action();
    } catch (error) {
      setProblem(error);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, []);
  return { run, busy, problem, setProblem };
}

// Everything that waits for an answer from me. The number on the bell counts these.
export function waitingForMe({ ask, incoming, plans, borrowing, lending, admin }) {
  return {
    // about my own request
    mine: ask && (ask.offers.length > 0 || (ask.status === 'open' && ask.stillAsked)) ? [ask] : [],
    asks: incoming,
    plans,
    pickups: [...borrowing, ...lending].filter((b) => b.handoverAsked && b.myHandover === null), // did you meet?
    bookings: lending.filter((b) => b.status === 'held' && (!b.confirmed || b.stillOk)),
    returns: lending.filter((b) => b.saysReturned && b.status !== 'disputed'),
    admin: Object.entries(admin ?? {}).flatMap(([kind, n]) => Array(n).fill(kind)), // only admins have this
  };
}
export const countOf = (waiting) => Object.values(waiting).reduce((sum, list) => sum + list.length, 0);
