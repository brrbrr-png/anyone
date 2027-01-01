// The demo: several phones next to each other, in a private practice campus with made-up students.
// Each phone is this same website in a frame, signed in as another student. One large card says what to do next.
import { useEffect, useState } from 'react';
import { call } from '../api.js';
import { useAction } from '../data.jsx';
import { go } from '../router.js';
import { demo } from '../storage.js';
import { Go, Problem } from '../ui.jsx';

const ADMIN = 9,
  LOOK_MS = 1500,
  PLACE = 'Library, Main door';

// Looks at the borrower's phone again and again, so the card always fits what really happened.
function useBorrower(token) {
  const [home, setHome] = useState(null);
  useEffect(() => {
    if (!token) return undefined;
    let timer,
      stopped = false;
    const look = async () => {
      const next = await call('GET', '/home', { token }).catch(() => null);
      if (stopped) return;
      if (next) setHome(next);
      timer = setTimeout(look, LOOK_MS);
    };
    look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [token]);
  return home;
}

// What to do now: the step (1 to 5), the phones to use, and the taps in order.
function nextStep(home, names, late) {
  const [asker, ...helpers] = names,
    all = [1, 2, 3],
    phone = (person) => 1 + Math.max(0, helpers.indexOf(person));
  if (late && home?.borrowing.some((b) => b.moved))
    return {
      key: 'moved',
      title: 'Everyone said yes, so the plan is saved',
      phones: [],
      taps: [],
      text: `${asker} has another cable for the same time. Look at Activity on ${asker}’s phone. If one person says no, nothing changes, and the app looks for a different plan.`,
    };
  if (late)
    return {
      key: 'late',
      title: 'An item is late. Say yes on all four phones',
      phones: [0, ...all],
      taps: ['The bell', 'Yes'],
      text: `${asker} has an HDMI cable next, but it did not come back. The app looks for another one and asks everyone who must agree. It can take some seconds until the question arrives.`,
    };
  const ask = home?.ask,
    loan = home?.borrowing.find((b) => b.askId && b.askId === ask?.id);
  if (loan?.status === 'held')
    return {
      key: 'meet',
      step: 3,
      title: `On ${loan.person}’s phone, type this code`,
      phones: [phone(loan.person)],
      code: loan.code,
      taps: ['Hand it over'],
      text: `When they meet, ${asker} shows the code. ${loan.person} types it first and then gives the iron, so there is always a record. If you do not see the box for the code, tap Activity and then “Your iron”.`,
    };
  if (loan?.saysReturned)
    return {
      key: 'back',
      step: 4,
      title: `On ${loan.person}’s phone, tap`,
      phones: [phone(loan.person)],
      taps: ['I got it back'],
      text: 'The owner confirms that the iron is back.',
    };
  if (loan)
    return {
      key: 'return',
      step: 4,
      title: `Give it back. On ${asker}’s phone, tap`,
      phones: [0],
      taps: ['I returned it', 'Yes, I returned it'],
      text: `${asker} has the iron now.`,
    };
  if (ask?.offers.length && ask.status !== 'matched')
    return {
      key: 'offer',
      step: 2,
      title: `Someone made an offer. On ${asker}’s phone, tap`,
      phones: [0],
      taps: ['The bell', `${ask.offers[0].person} has an iron for you`, 'Yes, I still need it'],
      text: `${asker} decides about each offer. Until then, nothing is reserved, and nobody has to wait at the meeting place.`,
    };
  if (ask?.status === 'open')
    return ask.stillAsked
      ? {
          key: 'still',
          step: 2,
          title: `Two hours later. Say yes on ${helpers[0]}’s phone`,
          phones: [1],
          taps: ['The bell', 'Yes, I’m near', 'Lend it'],
          text: `Nobody said yes, so ${asker}’s phone now asks “Do you still need it?”. The request does not just disappear, and ${helpers[0]} can still help.`,
        }
      : {
          key: `wait-${ask.id}`,
          step: 2,
          title: 'Say yes on one of these three phones',
          phones: all,
          taps: ['The bell', 'Yes, I’m near', 'Lend it'],
          race: true,
          skip: true,
          text: `${helpers.join(', ')} each have an iron. All of them just got the question. Everyone else on the campus can see it under “Open requests”.`,
        };
  if (ask?.status === 'matched')
    return {
      key: 'done',
      step: 5,
      title: 'Done! That was one complete loan',
      phones: [],
      taps: [],
      again: true,
      text: 'Now try what happens when an item is late, or ask for something else.',
    };
  return {
    key: 'ask',
    step: 1,
    title: `Ask for an iron. On ${asker}’s phone, tap`,
    phones: [0],
    taps: ['Room', 'Iron', '1 hour', 'Next', 'Ask now'],
    ask: true,
    text: '“Room” is on the first page, below “What do you need?”.',
  };
}

export default function Demo() {
  const [data, setData] = useState(demo.read),
    [shown, setShown] = useState(0),
    [news, setNews] = useState(''),
    [late, setLate] = useState(false),
    [opened, setOpened] = useState({}),
    { run, busy, problem } = useAction();
  const start = () =>
    run(async () => {
      const made = await call('POST', '/demo');
      demo.save(made);
      setNews('');
      setLate(false);
      setOpened({});
      setShown(0);
      setData(made);
    });
  const tokens = data?.phones.map((p) => p.token),
    home = useBorrower(tokens?.[0]),
    names = data?.phones.map((p) => p.name) ?? [];
  const step = data && nextStep(home, names, late),
    first = step?.phones[0];
  // A small screen shows one phone, so it changes to the one that the step needs.
  useEffect(() => {
    if (first !== undefined) setShown(first);
  }, [step?.key, first]);

  // A button did what a person would tap, so we open the page that this phone would show now.
  const open = (phone, page) => setOpened((pages) => ({ ...pages, [phone]: page }));
  const askForMe = () =>
    run(async () => {
      setNews('');
      const { id } = await call('POST', '/asks', {
        token: tokens[0],
        body: { typeId: data.typeId, minutes: 60, place: PLACE },
      });
      open(0, `request?${id}`); // the number is only there to load it again for the next request
    });
  // Three real requests at the same moment. The database lets only one of them win.
  const race = () =>
    run(async () => {
      const answers = await Promise.all(
        tokens.slice(1).map((token) => call('POST', `/asks/${home.ask.id}/accept`, { token }).catch(() => null)),
      );
      const won = answers.findIndex((a) => a?.accepted);
      if (won >= 0) open(won + 1, `booking/${answers[won].bookingId}`); // the page with the box for the code
      const others = answers.filter((a) => a?.reason === 'matched').length;
      setNews(
        won < 0
          ? ''
          : `All three said yes at the same moment. ${names[won + 1]} was first. The other ${others} see that someone else was faster. One iron, one yes.`,
      );
    });
  const skip = () =>
    run(async () => {
      setNews('');
      await call('POST', '/demo/skip', { token: tokens[0] });
    });
  const makeLate = () =>
    run(async () => {
      await call('POST', '/demo/bookings', { token: tokens[0] });
      await call('POST', '/demo/late', { token: tokens[0] });
      setNews('');
      setLate(true);
    });

  if (!data)
    return (
      <main className="demo intro">
        <h1>Try Anyone? with four phones</h1>
        <p className="lead">
          You get your own practice campus with made-up students. You control the phone of the person who asks and the
          phones of three people who can help. The gold card tells you each step. Time runs 4 times faster, so 2 minutes
          become 30 seconds.
        </p>
        <Problem error={problem} />
        <Go onClick={start} disabled={busy}>
          {busy ? 'Making your campus…' : 'Start the demo'}
        </Go>
        <button type="button" className="text" onClick={() => go('/')}>
          Back to sign in
        </button>
      </main>
    );
  const all = [
    ...data.phones.map((p, i) => [i, p.name, p.role === 'borrower' ? 'needs something' : 'can help']),
    [ADMIN, data.admin.name, 'is the admin'],
  ];
  return (
    <main className="demo">
      <h1>Anyone? demo</h1>
      <section className="do" aria-live="polite" key={step.key}>
        {step.step && (
          <p className="do-count">
            <b>{step.step}</b> <span>of 5</span>
          </p>
        )}
        <div className="do-what">
          {step.taps.length > 0 && <p className="do-now">Do this now</p>}
          <h2>{step.title}</h2>
          {step.taps.length > 0 && (
            <ol className="taps">
              {step.code && <li className="do-code">{step.code}</li>}
              {step.taps.map((tap) => (
                <li key={tap}>{tap}</li>
              ))}
            </ol>
          )}
          <p>{step.text}</p>
          {news && (
            <p className="do-news" role="status">
              {news}
            </p>
          )}
          <Problem error={problem} />
        </div>
        <div className="do-more">
          {step.ask && (
            <button type="button" disabled={busy || !home} onClick={askForMe}>
              Do it for me
            </button>
          )}
          {step.race && (
            <button type="button" disabled={busy} onClick={race}>
              All three say yes at once
            </button>
          )}
          {step.skip && (
            <button type="button" disabled={busy} onClick={skip}>
              Nobody answers for 2 hours
            </button>
          )}
          {!late && (step.ask || step.again) && (
            <button type="button" disabled={busy} onClick={makeLate}>
              Make an item late
            </button>
          )}
          {step.again && (
            <button type="button" disabled={busy} onClick={askForMe}>
              Ask for the iron again
            </button>
          )}
          <button type="button" className="quiet" disabled={busy} onClick={start}>
            Start again
          </button>
        </div>
      </section>
      <nav className="pick" aria-label="Phones">
        {all.map(([n, name]) => (
          <button
            type="button"
            key={n}
            aria-pressed={shown === n}
            className={step.phones.includes(n) ? 'use' : ''}
            onClick={() => setShown(n)}
          >
            {name}
          </button>
        ))}
      </nav>
      <div className="phones">
        {all.map(([n, name, role]) => (
          <figure
            key={`${data.blockId}-${n}`}
            className={`${shown === n ? 'shown' : ''} ${step.phones.includes(n) ? 'use' : ''}`}
          >
            <figcaption>
              <b>{name}</b> {role}
              {step.phones.includes(n) && <span className="here">Use this phone</span>}
            </figcaption>
            <div className="glass">
              <iframe src={`/phone/${n}/${n === ADMIN ? 'admin' : (opened[n] ?? '')}`} title={`${name}’s phone`} />
            </div>
          </figure>
        ))}
      </div>
    </main>
  );
}
