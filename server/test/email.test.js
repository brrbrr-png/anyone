import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emailSender } from '../src/start.js';

const env = {
  BREVO_KEY: 'mock-api-key',
  EMAIL_FROM: 'sender@example.com',
  NODE_ENV: 'production',
};

test('Brevo sends the OTP with the correct sender and recipient', async (t) => {
  const mockedFetch = t.mock.method(globalThis, 'fetch',
    async () => ({ ok: true, status: 201 }));

  const sendEmail = emailSender(env);

  await sendEmail('student@college.edu', '123456');

  assert.equal(mockedFetch.mock.callCount(), 1);

  const [url, options] = mockedFetch.mock.calls[0].arguments;
  const body = JSON.parse(options.body);

  assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers['api-key'], env.BREVO_KEY);
  assert.equal(body.sender.email, env.EMAIL_FROM);
  assert.equal(body.sender.name, 'Anyone?');
  assert.equal(body.to[0].email, 'student@college.edu');
  assert.ok(body.textContent.includes('123456'));
});

test('Brevo API failures are handled', async (t) => {
  t.mock.method(globalThis, 'fetch',
    async () => ({ ok: false, status: 401 }));

  const sendEmail = emailSender(env);

  await assert.rejects(
    sendEmail('student@college.edu', '123456'),
    /Brevo email failed: 401/
  );
});

test('production refuses to send when email delivery is not configured', async () => {
  const sendEmail = emailSender({
    NODE_ENV: 'production',
  });

  await assert.rejects(
    sendEmail('student@college.edu', '123456'),
    /Email delivery is not configured/
  );
});