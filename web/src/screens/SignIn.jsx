// Signing in, in at most three steps: email, the code we sent, and (the first time) name and places.
import gsap from 'gsap';
import { useEffect, useRef, useState } from 'react';
import { call } from '../api.js';
import { actor, peek } from '../art/scenes.js';
import { Scene } from '../art/Scene.jsx';
import { useAction } from '../data.jsx';
import { go } from '../router.js';
import { waitingEmail } from '../storage.js';
import { AreaField, Choices, Field, Page, SPOTS_WHY, SpotChoices, TextButton } from '../ui.jsx';

const WAIT = 60; // seconds before another code can be sent, the same as on the server

export default function SignIn({ onSignedIn }) {
  const [email, setEmail] = useState(() => waitingEmail.read() ?? ''), [step, setStep] = useState(email ? 'code' : 'email');
  const [code, setCode] = useState(''), [news, setNews] = useState(''), [wait, setWait] = useState(0);
  const [blocks, setBlocks] = useState([]), [person, setPerson] = useState({ name: '', blockId: null, areaId: null, spots: [] }), [missing, setMissing] = useState('');
  const { run, busy, problem, setProblem } = useAction(), first = useRef(null), mascot = useRef(null);

  // After each step, go straight to the next box. Not on the first screen, so the keyboard doesn't hide it.
  const shownStep = useRef(step);
  useEffect(() => { if (shownStep.current !== step) first.current?.focus(); shownStep.current = step; }, [step]);
  useEffect(() => { if (wait) { const timer = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(timer); } }, [wait]);

  function goTo(next) {
    setNews('');
    setProblem(null);
    if (next !== 'details') setCode('');
    waitingEmail.save(next === 'email' ? null : email.trim());
    setStep(next);
  }

  const sendCode = () => run(async () => {
    try {
      await call('POST', '/login/code', { body: { email } });
    } catch (error) {
      // A code is already on its way, for example after a page reload. So let them type it.
      if (error.code !== 'TOO_SOON' || step === 'code') throw error;
    }
    setCode('');
    setWait(WAIT);
    if (step === 'code') { setNews('We sent a new code. The old one no longer works.'); first.current?.focus(); } else goTo('code');
  });

  const checkCode = (typed, details = {}) => run(async () => {
    let answer;
    try {
      answer = await call('POST', '/login', { body: { email, code: typed, ...details } });
    } catch (error) {
      if (error.code === 'CODE_EXPIRED') goTo('code');
      throw error;
    }
    if (answer.token) { waitingEmail.save(null); go('/', { replace: true }); return onSignedIn(answer.token); }
    if (answer.newAccount) {
      setBlocks(answer.blocks);
      if (answer.blocks.length === 1) setPerson((p) => ({ ...p, blockId: answer.blocks[0].id }));
      return goTo('details');
    }
    setCode('');
    first.current?.focus();
    throw new Error(answer.triesLeft ? `That code isn’t right. You have ${answer.triesLeft} ${answer.triesLeft === 1 ? 'try' : 'tries'} left.` : 'That was the last try for this code. Send a new one.');
  });

  const typeCode = (event) => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && digits !== code) checkCode(digits);
  };
  // The backpack reads what you type.
  const read = (event) => {
    if (!mascot.current || !event.target.value) return;
    gsap.killTweensOf(mascot.current.s, 'lx,ly,turn');
    Object.assign(mascot.current.s, { ly: 1, turn: 0, lx: Math.min(event.target.value.length, 20) / 10 - 1 });
  };
  const areas = blocks.find((b) => b.id === person.blockId)?.areas ?? [];
  const submit = (action) => (event) => { event.preventDefault(); action(); };
  const page = { bare: true, stage: <Scene scene="in" className="stage" html={`<div class="peek">${actor('peek-in')}</div>`} play={(el) => { mascot.current = peek(el); }} /> };

  if (step === 'email') return (
    <Page {...page} id="in" title="Borrow it from someone on campus" lead="Sign in with your college email. We send you a code.">
      <form className="form" onSubmit={submit(sendCode)} onInput={read}>
        <Field label="College email" type="email" name="email" autoComplete="email" autoCapitalize="none" spellCheck="false" required placeholder="you@college.edu"
          inputRef={first} value={email} onChange={(e) => setEmail(e.target.value)} problem={problem?.message} />
        <button className="go" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
        <button type="button" className="plain" onClick={() => go('/demo')}>Try the demo, without an account</button>
      </form>
    </Page>
  );
  if (step === 'code') return (
    <Page {...page} id="in" title="Type the code" lead={`We sent 6 digits to ${email}. The code works for 10 minutes.`}>
      <form className="form" onSubmit={submit(() => checkCode(code))} onInput={read}>
        <Field label="Code" className="digits" name="code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" title="The 6 digits from the email"
          inputRef={first} value={code} onChange={typeCode} problem={problem?.message} hint="Can’t find it? Look in your spam folder." />
        <button className="go" disabled={busy}>{busy ? 'Checking…' : 'Sign in'}</button>
        <p className="empty" role="status">{news}</p>
        <TextButton onClick={sendCode} disabled={busy || wait > 0}>{wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}</TextButton>
        <TextButton onClick={() => goTo('email')} disabled={busy}>Use another email</TextButton>
      </form>
    </Page>
  );
  return (
    <Page {...page} id="in" title="Tell us about you" lead="Other students see your name only after a yes.">
      <form className="form" onSubmit={submit(() => (!person.spots.length ? setMissing('Choose at least one place.') : checkCode(code, { name: person.name.trim(), blockId: person.blockId, areaId: person.areaId, spots: person.spots })))} onInput={read}>
        <Field label="Your name" name="name" autoComplete="given-name" maxLength={40} required pattern=".*\S.*" title="Type your name"
          inputRef={first} value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
        {blocks.length > 1 && <Choices legend="Your campus" name="block" className="chips two-up" value={person.blockId} onChange={(blockId) => setPerson({ ...person, blockId, areaId: null })} options={blocks.map((b) => [b.id, b.name])} />}
        {!blocks.length && <p className="bad">Anyone? is not open on a campus yet. Try the demo first.</p>}
        {areas.length > 0 && <AreaField label="Where do you live?" none="Not in a hostel" areas={areas} value={person.areaId} onChange={(areaId) => setPerson({ ...person, areaId })} />}
        <SpotChoices legend="Where do you spend most of your time?" value={person.spots} problem={missing} onChange={(spots) => { setPerson({ ...person, spots }); setMissing(''); }} />
        <p className="empty">{SPOTS_WHY}</p>
        {problem && <p className="bad" role="alert">{problem.message}</p>}
        <button className="go" disabled={busy || !person.blockId}>{busy ? 'Starting…' : 'Start'}</button>
      </form>
    </Page>
  );
}
