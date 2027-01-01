// Calls to the server, and the rules that all screens share.
import { act, renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { call } from '../src/api.js';
import { countOf, useAction, waitingForMe } from '../src/data.jsx';
import { fakeServer, homeWith, problem } from './fake-server.js';

test('a call sends the sign-in token and the body', async () => {
  const calls = fakeServer({ 'POST /asks': { id: 7 } });
  expect(await call('POST', '/asks', { token: 'abc', body: { typeId: 1 } })).toEqual({ id: 7 });
  expect(calls).toEqual([{ name: 'POST /asks', sent: { typeId: 1 }, token: 'Bearer abc' }]);
});

test('each kind of failure has a code and plain words', async () => {
  fakeServer({ 'GET /home': problem(429, 'SLOW_DOWN', 'Too many tries.') });
  await expect(call('GET', '/home')).rejects.toMatchObject({ code: 'SLOW_DOWN', message: 'Too many tries.' });

  vi.stubGlobal('fetch', async () => new Response('<h1>Bad gateway</h1>', { status: 502 }));
  await expect(call('GET', '/home')).rejects.toMatchObject({ code: 'SERVER_ERROR' });

  vi.stubGlobal('fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
  await expect(call('GET', '/home')).rejects.toMatchObject({ code: 'OFFLINE' });
});

test('two quick taps run the action only once', async () => {
  const { result } = renderHook(useAction);
  let finish;
  const action = vi.fn(() => new Promise((resolve) => (finish = resolve)));
  act(() => {
    result.current.run(action);
    result.current.run(action);
  });
  expect(action).toHaveBeenCalledTimes(1);
  expect(result.current.busy).toBe(true);
  await act(async () => finish());
  expect(result.current.busy).toBe(false);
});

test('a failed action keeps its problem, and can run again', async () => {
  const { result } = renderHook(useAction);
  await act(() => result.current.run(() => Promise.reject(new Error('No internet'))));
  expect(result.current.problem.message).toBe('No internet');
  expect(await act(() => result.current.run(async () => 'done'))).toBe('done');
  expect(result.current.problem).toBeNull();
});

test('the bell counts only what waits for my answer', () => {
  const count = (changes) => countOf(waitingForMe(homeWith(changes)));
  const loan = { status: 'held', confirmed: true, handoverAsked: false, myHandover: null, saysReturned: false };
  expect(count()).toBe(0);
  expect(count({ ask: { status: 'open', offers: [], stillAsked: false } })).toBe(0);
  expect(count({ ask: { status: 'open', offers: [{ helperId: 2 }] } })).toBe(1);
  expect(count({ incoming: [{}, {}], plans: [{}] })).toBe(3);
  expect(count({ lending: [loan] })).toBe(0);
  expect(count({ lending: [{ ...loan, confirmed: false }] })).toBe(1);
  expect(count({ borrowing: [{ ...loan, handoverAsked: true }] })).toBe(1);
  expect(count({ borrowing: [{ ...loan, handoverAsked: true, myHandover: true }] })).toBe(0);
  expect(count({ admin: { reports: 2, loans: 1 } })).toBe(3);
});
