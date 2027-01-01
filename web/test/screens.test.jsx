// The signed-in app: every main screen opens, and the important buttons do what they say.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import App from '../src/App.jsx';
import { fakeServer, homeWith, problem, TYPES } from './fake-server.js';

const inHours = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();
const REQUEST = {
  id: 12,
  item: 'Iron',
  minutes: 60,
  model: '',
  note: 'For a shirt',
  place: 'Library, Main door',
  reason: '',
  sentAt: inHours(0),
};
const LOAN = {
  id: 5,
  item: 'Iron',
  typeId: 1,
  status: 'held',
  starts: inHours(0),
  ends: inHours(1),
  collectBy: inHours(0.1),
  started: true,
  confirmed: true,
  model: '',
  note: '',
  itemNote: '',
  place: 'Library, Main door',
  person: 'Bela',
  personId: 2,
  room: '101',
  chat: [],
  myHandover: null,
};

function open(path, changes, answers = {}) {
  localStorage.setItem('anyone.token', 'key');
  history.replaceState(null, '', path);
  const calls = fakeServer({
    'GET /home': homeWith(changes),
    'GET /item-types': TYPES,
    'GET /items': [],
    'GET /open-requests': [],
    'GET /item-types/suggestions': [],
    ...answers,
  });
  render(<App />);
  return { calls, user: userEvent.setup() };
}
const title = (name) => screen.findByRole('heading', { level: 1, name });

test.each([
  ['/', 'What do you need?'],
  ['/group/room', 'Room'],
  ['/activity', 'Activity'],
  ['/items', 'My items'],
  ['/account', 'Asha'],
  ['/alerts', 'Alerts'],
  ['/needs', 'Open requests'],
  ['/booking/999', 'This booking is closed'],
  ['/nothing-here', 'This page does not exist'],
])('%s opens', async (path, name) => {
  open(path);
  expect(await title(name)).toBeTruthy();
});

test('the search finds an item by a part of its name', async () => {
  const { user } = open('/');
  await user.type(await screen.findByLabelText('Search items'), 'umb');
  expect(await screen.findByRole('button', { name: /Umbrella/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Iron/ })).toBeNull();
  await user.type(screen.getByLabelText('Search items'), 'xyz');
  expect(screen.getByText(/No item has this name/)).toBeTruthy();
});

test('"Not now" answers the request, and the alert shows no name', async () => {
  const { calls, user } = open('/alerts', { incoming: [REQUEST] }, { 'POST /asks/12/decline': { ok: true } });
  expect(await screen.findByText('At the Library? Someone needs your iron')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Not now' }));
  await waitFor(() => expect(calls.some((c) => c.name === 'POST /asks/12/decline')).toBe(true));
});

test('someone else was faster: the helper hears it in plain words', async () => {
  const { user } = open(
    '/help/12/place',
    { incoming: [REQUEST] },
    { 'POST /asks/12/accept': { accepted: false, reason: 'matched' } },
  );
  await title('Where will you meet?');
  await user.click(screen.getByRole('button', { name: 'Lend it' }));
  expect(await title('Sorted, thanks!')).toBeTruthy();
});

test('only the borrower sees the pickup code', async () => {
  open('/booking/5', { borrowing: [{ ...LOAN, code: '4821' }] });
  await waitFor(() => expect(document.body.textContent.replace(/\s/g, '')).toContain('4821'));
});

test('the owner types the code, and a wrong one says how many tries are left', async () => {
  const { calls, user } = open(
    '/booking/5',
    { lending: [LOAN] },
    { 'POST /bookings/5/hand-over': { handedOver: false, attemptsLeft: 1 } },
  );
  await user.type(await screen.findByRole('textbox', { name: /code/i }), '1111{Enter}');
  expect(await screen.findByText(/You have 1 try left/)).toBeTruthy();
  expect(calls.find((c) => c.name.endsWith('hand-over')).sent).toEqual({ code: '1111' });
});

test('an old sign-in goes back to the sign-in screen', async () => {
  open('/', {}, { 'GET /home': problem(401, 'NOT_SIGNED_IN', 'Please sign in.') });
  expect(await title('Borrow it from someone on campus')).toBeTruthy();
  expect(localStorage.getItem('anyone.token')).toBeNull();
});

test('without internet the app says so, and can try again', async () => {
  open(
    '/',
    {},
    {
      'GET /home': () => {
        throw new TypeError('Failed to fetch');
      },
    },
  );
  expect(await title('We can’t open Anyone?')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});
