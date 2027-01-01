// Signing in, a new account, and the problems on the way.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import SignIn from '../src/screens/SignIn.jsx';
import { fakeServer, problem } from './fake-server.js';

const button = (name) => screen.getByRole('button', { name });
const title = (name) => screen.findByRole('heading', { level: 1, name });

function open(answers) {
  const calls = fakeServer(answers),
    onSignedIn = vi.fn();
  render(<SignIn onSignedIn={onSignedIn} />);
  return { calls, onSignedIn, user: userEvent.setup() };
}
async function askForCode(user) {
  await user.click(button('I’m new, create an account'));
  await user.type(screen.getByLabelText('College email'), 'asha@college.edu');
  await user.click(button('Send code'));
  await title('Type the code');
}

test('email and password sign a student in', async () => {
  const { calls, onSignedIn, user } = open({ 'POST /login/password': { token: 'key' } });
  await user.type(screen.getByLabelText('College email'), 'asha@college.edu');
  await user.type(screen.getByLabelText('Password'), 'mango tree 7');
  await user.click(button('Sign in'));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith('key'));
  expect(calls[0].sent).toEqual({ email: 'asha@college.edu', password: 'mango tree 7' });
});

test('a wrong password shows the words of the server, and the student stays', async () => {
  const { onSignedIn, user } = open({ 'POST /login/password': problem(409, 'BAD_LOGIN', 'They don’t match.') });
  await user.type(screen.getByLabelText('College email'), 'asha@college.edu');
  await user.type(screen.getByLabelText('Password'), 'wrong');
  await user.click(button('Sign in'));
  expect((await screen.findByRole('alert')).textContent).toBe('They don’t match.');
  expect(onSignedIn).not.toHaveBeenCalled();
});

test('a new student: code, wrong code, details, and then the account', async () => {
  const { calls, onSignedIn, user } = open({
    'POST /login/code': { sent: true },
    'POST /login': ({ code, password }) => {
      if (code !== '123456') return { wrongCode: true, triesLeft: 1 };
      return password
        ? { token: 'key', created: true }
        : { newAccount: true, blocks: [{ id: 1, name: 'Main', areas: [] }] };
    },
  });
  await askForCode(user);
  expect(button(/Send a new code in/).disabled).toBe(true);

  await user.type(screen.getByLabelText('Code'), '111111'); // the sixth digit sends it
  expect((await screen.findByRole('alert')).textContent).toMatch(/1 try left/);
  await user.type(screen.getByLabelText('Code'), '123456');
  await title('Tell us about you');

  await user.type(screen.getByLabelText('Your name'), 'Asha');
  await user.type(screen.getByLabelText('Choose a password'), 'mango tree 7');
  await user.click(button('Start'));
  expect(screen.getByText('Choose one.')).toBeTruthy(); // the gender is missing
  expect(onSignedIn).not.toHaveBeenCalled();

  await user.click(screen.getByLabelText('Female'));
  await user.click(screen.getByLabelText('Library'));
  await user.click(button('Start'));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith('key'));
  expect(calls.at(-1).sent).toMatchObject({
    code: '123456',
    name: 'Asha',
    gender: 'female',
    blockId: 1,
    spots: ['Library'],
  });
  expect(location.pathname).toBe('/welcome');
});

test('too many codes: the student sees why, and stays on the email', async () => {
  const { user } = open({ 'POST /login/code': problem(429, 'SLOW_DOWN', 'Too many tries.') });
  await user.click(button('Forgot password'));
  await user.type(screen.getByLabelText('College email'), 'asha@college.edu');
  await user.click(button('Send code'));
  expect((await screen.findByRole('alert')).textContent).toBe('Too many tries.');
  expect(await title('Forgot your password?')).toBeTruthy();
});

test('a page reload while the student looks for the email goes back to the code', async () => {
  const { user } = open({ 'POST /login/code': { sent: true } });
  await askForCode(user);
  render(<SignIn onSignedIn={() => {}} />, { container: document.body.appendChild(document.createElement('div')) });
  expect(screen.getAllByRole('heading', { level: 1, name: 'Type the code' })).toHaveLength(2);
});
