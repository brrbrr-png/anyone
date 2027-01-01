// Signing in with a password. A new account and a forgotten password first need the code that we send by email:
//   signin    email and password
//   email     where we send the code. "forgot" only changes the words
//   code      the 6 digits
//   password  they have an account, so they only choose a new password
//   details   a new account: name, password, gender and places. After that, the app asks what they can lend
import { useEffect, useRef, useState } from 'react';
import { call } from '../api.js';
import { Scene } from '../art/Scene.jsx';
import { actor, peek } from '../art/scenes.js';
import { useAction } from '../data.jsx';
import { go } from '../router.js';
import { greeting, waitingEmail } from '../storage.js';
import { AreaField, Choices, Field, GenderChoice, Page, SPOTS_WHY, SpotChoices, TextButton } from '../ui.jsx';

const WAIT = 60; // seconds before another code can be sent, the same as on the server
const MIN_PASSWORD = 8; // also the same as on the server

function PasswordField({ fresh, ...props }) {
  const [shown, setShown] = useState(false),
    { inputRef, label = 'Password', hint, problem, ...input } = props;
  return (
    <Field label={label} hint={hint} problem={problem}>
      {(about) => (
        <span className="secret">
          <input
            ref={inputRef}
            {...about}
            type={shown ? 'text' : 'password'}
            name="password"
            required
            minLength={fresh ? MIN_PASSWORD : undefined}
            maxLength={100}
            autoComplete={fresh ? 'new-password' : 'current-password'}
            autoCapitalize="none"
            spellCheck="false"
            {...input}
          />
          <TextButton aria-pressed={shown} aria-label="Show the password" onClick={() => setShown(!shown)}>
            {shown ? 'Hide' : 'Show'}
          </TextButton>
        </span>
      )}
    </Field>
  );
}

export default function SignIn({ onSignedIn }) {
  const [email, setEmail] = useState(() => waitingEmail.read() ?? ''),
    [step, setStep] = useState(email ? 'code' : 'signin'),
    [forgot, setForgot] = useState(false),
    [password, setPassword] = useState('');
  const [code, setCode] = useState(''),
    [news, setNews] = useState(''),
    [wait, setWait] = useState(0);
  const [blocks, setBlocks] = useState([]),
    [person, setPerson] = useState({ name: '', gender: null, blockId: null, areaId: null, spots: [] }),
    [missing, setMissing] = useState({});
  const { run, busy, problem, setProblem } = useAction(),
    first = useRef(null);

  // After each step, go straight to the next box. Not on the first screen, so the keyboard doesn't hide it.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current !== step) first.current?.focus();
    shownStep.current = step;
  }, [step]);
  useEffect(() => {
    if (wait) {
      const timer = setTimeout(() => setWait(wait - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [wait]);

  function goTo(next) {
    setNews('');
    setProblem(null);
    if (!['details', 'password'].includes(next)) setCode('');
    waitingEmail.save(['signin', 'email'].includes(next) ? null : email.trim());
    setStep(next);
  }

  const enter = ({ token, created }) => {
    waitingEmail.save(null);
    greeting.save(created ? null : 'yes');
    go(created ? '/welcome' : '/', { replace: true });
    onSignedIn(token);
  };
  const signIn = () => run(async () => enter(await call('POST', '/login/password', { body: { email, password } })));
  const start = (forgotten) => {
    setForgot(forgotten);
    setPassword('');
    goTo('email');
  };

  const sendCode = () =>
    run(async () => {
      try {
        await call('POST', '/login/code', { body: { email } });
      } catch (error) {
        // A code is already on its way, for example after a page reload. So let them type it.
        if (error.code !== 'TOO_SOON' || step === 'code') throw error;
      }
      setCode('');
      setWait(WAIT);
      if (step === 'code') {
        setNews('We sent a new code. The old one no longer works.');
        first.current?.focus();
      } else goTo('code');
    });

  const checkCode = (typed, details = {}) =>
    run(async () => {
      let answer;
      try {
        answer = await call('POST', '/login', { body: { email, code: typed, ...details } });
      } catch (error) {
        if (error.code === 'CODE_EXPIRED') goTo('code');
        throw error;
      }
      if (answer.token) return enter(answer);
      if (answer.newPassword) return goTo('password');
      if (answer.newAccount) {
        setBlocks(answer.blocks);
        if (answer.blocks.length === 1) setPerson((p) => ({ ...p, blockId: answer.blocks[0].id }));
        return goTo('details');
      }
      setCode('');
      first.current?.focus();
      throw new Error(
        answer.triesLeft
          ? `That code isn’t right. You have ${answer.triesLeft} ${answer.triesLeft === 1 ? 'try' : 'tries'} left.`
          : 'That was the last try for this code. Send a new one.',
      );
    });

  const typeCode = (event) => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && digits !== code) checkCode(digits);
  };
  const saveDetails = () => {
    const bad = {
      gender: !person.gender && 'Choose one.',
      spots: !person.spots.length && 'Choose at least one place.',
    };
    setMissing(bad);
    if (bad.gender || bad.spots) return document.querySelector(`[name="${bad.gender ? 'gender' : 'spots'}"]`)?.focus();
    checkCode(code, { ...person, password, name: person.name.trim() });
  };
  const areas = (blocks.find((b) => b.id === person.blockId)?.areas ?? []).filter(
    (a) => !a.gender || a.gender === person.gender,
  );
  const newPassword = {
    fresh: true,
    value: password,
    onChange: (e) => setPassword(e.target.value),
    hint: `At least ${MIN_PASSWORD} characters. Don’t use the one from your college account.`,
  };
  // So the phone saves the password with the right email.
  const username = <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />;
  const submit = (action) => (event) => {
    event.preventDefault();
    action();
  };
  const page = { bare: true, stage: <Scene scene="in" className="stage" html={actor('peek-in')} play={peek} /> };

  const emailBox = {
    label: 'College email',
    type: 'email',
    name: 'email',
    autoCapitalize: 'none',
    spellCheck: 'false',
    required: true,
    placeholder: 'you@college.edu',
    inputRef: first,
    value: email,
    onChange: (e) => setEmail(e.target.value),
  };

  if (step === 'signin')
    return (
      <Page {...page} id="in" title="Borrow it from someone on campus" lead="Sign in with your college email.">
        <form className="form" onSubmit={submit(signIn)}>
          <Field {...emailBox} autoComplete="username" />
          <PasswordField value={password} onChange={(e) => setPassword(e.target.value)} problem={problem?.message} />
          <button className="go" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <TextButton onClick={() => start(true)} disabled={busy}>
            Forgot password
          </TextButton>
          <button type="button" className="plain" disabled={busy} onClick={() => start(false)}>
            I’m new, create an account
          </button>
          <button type="button" className="plain" onClick={() => go('/demo')}>
            Try the demo, without an account
          </button>
        </form>
      </Page>
    );
  if (step === 'email')
    return (
      <Page
        {...page}
        id="in"
        title={forgot ? 'Forgot your password?' : 'Create your account'}
        lead={
          forgot
            ? 'We send a code to your email. Then you choose a new password.'
            : 'First we check your college email. We send you a code.'
        }
      >
        <form className="form" onSubmit={submit(sendCode)}>
          <Field {...emailBox} autoComplete="email" problem={problem?.message} />
          <button className="go" disabled={busy}>
            {busy ? 'Sending…' : 'Send code'}
          </button>
          <TextButton onClick={() => goTo('signin')} disabled={busy}>
            Back to sign in
          </TextButton>
        </form>
      </Page>
    );
  if (step === 'code')
    return (
      <Page
        {...page}
        id="in"
        title="Type the code"
        lead={`We sent 6 digits to ${email}. The code works for 10 minutes.`}
      >
        <form className="form" onSubmit={submit(() => checkCode(code))}>
          <Field
            label="Code"
            className="digits"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            pattern="[0-9]{6}"
            title="The 6 digits from the email"
            inputRef={first}
            value={code}
            onChange={typeCode}
            problem={problem?.message}
            hint="Can’t find it? Look in your spam folder."
          />
          <button className="go" disabled={busy}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
          <p className="empty" role="status">
            {news}
          </p>
          <TextButton onClick={sendCode} disabled={busy || wait > 0}>
            {wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}
          </TextButton>
          <TextButton onClick={() => goTo('email')} disabled={busy}>
            Use another email
          </TextButton>
        </form>
      </Page>
    );
  if (step === 'password')
    return (
      <Page
        {...page}
        id="in"
        title="Choose a new password"
        lead={`You already have an account with ${email}. Your other phones will be signed out.`}
      >
        <form className="form" onSubmit={submit(() => checkCode(code, { password }))}>
          {username}
          <PasswordField {...newPassword} label="New password" inputRef={first} problem={problem?.message} />
          <button className="go" disabled={busy}>
            {busy ? 'Saving…' : 'Save and sign in'}
          </button>
        </form>
      </Page>
    );
  return (
    <Page {...page} id="in" title="Tell us about you" lead="Other students see your name only after a yes.">
      <form className="form" onSubmit={submit(saveDetails)}>
        <Field
          label="Your name"
          name="name"
          autoComplete="given-name"
          maxLength={40}
          required
          pattern=".*\S.*"
          title="Type your name"
          inputRef={first}
          value={person.name}
          onChange={(e) => setPerson({ ...person, name: e.target.value })}
        />
        {username}
        <PasswordField {...newPassword} label="Choose a password" />
        <GenderChoice
          value={person.gender}
          problem={missing.gender}
          onChange={(gender) => {
            setPerson({ ...person, gender, areaId: null });
            setMissing({ ...missing, gender: '' });
          }}
        />
        {blocks.length > 1 && (
          <Choices
            legend="Your campus"
            name="block"
            className="chips two-up"
            value={person.blockId}
            onChange={(blockId) => setPerson({ ...person, blockId, areaId: null })}
            options={blocks.map((b) => [b.id, b.name])}
          />
        )}
        {!blocks.length && <p className="bad">Anyone? is not open on a campus yet. Try the demo first.</p>}
        {areas.length > 0 && (
          <AreaField
            label="Where do you live?"
            none="Not in a hostel"
            areas={areas}
            value={person.areaId}
            onChange={(areaId) => setPerson({ ...person, areaId })}
          />
        )}
        <SpotChoices
          legend="Where do you spend most of your time?"
          value={person.spots}
          problem={missing.spots}
          onChange={(spots) => {
            setPerson({ ...person, spots });
            setMissing({ ...missing, spots: '' });
          }}
        />
        <p className="empty">{SPOTS_WHY}</p>
        {problem && (
          <p className="bad" role="alert">
            {problem.message}
          </p>
        )}
        <button className="go" disabled={busy || !person.blockId}>
          {busy ? 'Starting…' : 'Start'}
        </button>
      </form>
    </Page>
  );
}
