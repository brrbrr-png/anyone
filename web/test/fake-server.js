// Plays the server, so a test can check what a screen sends and how it shows each answer.
import { vi } from 'vitest';

// What GET /api/home sends to a student with nothing open. See server/src/home.js.
export const homeWith = (changes = {}) => ({
  now: new Date().toISOString(),
  me: {
    id: 1,
    name: 'Asha',
    room: '204',
    gender: 'female',
    spots: ['Library'],
    areaId: null,
    role: 'student',
    quiet: false,
    awayUntil: null,
    discreetHelper: false,
    blocked: false,
  },
  openRequests: 0,
  areas: [{ id: 5, name: 'Block 2' }],
  ask: null,
  incoming: [],
  plans: [],
  borrowing: [],
  lending: [],
  past: [],
  admin: null,
  ...changes,
});

export const TYPES = [
  { id: 1, name: 'Iron', group: 'room', models: [] },
  { id: 2, name: 'Umbrella', group: 'room', models: [] },
  { id: 3, name: 'HDMI cable', group: 'electronics', models: [] },
];

// A problem that the server reports, such as problem(409, 'ALREADY_BOOKED', 'Someone was faster.').
export const problem = (status, error, message) => ({ status, body: { error, message } });

// "answers" has one entry for each call, such as 'POST /login': the answer, or a function of what was sent.
// Returns every call that the website made, except the live connection.
export function fakeServer(answers) {
  const calls = [];
  vi.stubGlobal('fetch', async (url, { method = 'GET', body, headers } = {}) => {
    const path = url.replace('/api', '');
    if (path === '/live') return new Promise(() => {}); // stays open, and says nothing
    const sent = body && JSON.parse(body);
    calls.push({ name: `${method} ${path}`, sent, token: headers?.Authorization });
    const entry = answers[`${method} ${path}`];
    if (entry === undefined) throw new Error(`The test has no answer for ${method} ${path}`);
    const answer = typeof entry === 'function' ? entry(sent) : entry;
    return Response.json(answer.status >= 400 ? answer.body : answer, {
      status: answer.status >= 400 ? answer.status : 200,
    });
  });
  return calls;
}
