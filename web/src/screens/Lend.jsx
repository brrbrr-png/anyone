// Everything that waits for my yes or no.
import { useEffect, useState } from 'react';
import { Drawing } from '../art/Scene.jsx';
import { fullName, pictureOf, placeText, readPlace } from '../catalog.js';
import { countOf, useAction, useData, waitingForMe } from '../data.jsx';
import { an, lower, nowFor, placeName, sentences, span, thePlace, time, timeIn } from '../format.js';
import { go } from '../router.js';
import {
  Facts,
  Go,
  ItemStage,
  Page,
  Pin,
  PlaceFields,
  Problem,
  Quote,
  Row,
  Sticker,
  TextButton,
  usePlaceMap,
} from '../ui.jsx';

const question = (a) => `${a.place ? `At ${thePlace(placeName(a.place))}? ` : ''}Someone needs your ${lower(a.item)}`;

function Card({ item, title, text, note, children }) {
  return (
    <div className="alert">
      <Drawing name={pictureOf(item)} />
      <div>
        <b>{title}</b>
        <p>{text}</p>
        <Quote>{note}</Quote>
      </div>
      <div className="two">{children}</div>
    </div>
  );
}

export const OpenRow = ({ n }) => (
  <Row
    to="/needs"
    picture={<Sticker item="Umbrella" />}
    title="Open requests"
    note={`${n === 1 ? '1 person needs' : `${n} people need`} something now`}
  />
);

export function Alerts() {
  const { home, act } = useData(),
    { run, busy, problem } = useAction(),
    waiting = waitingForMe(home);
  const decline = (a) => run(() => act('POST', `/asks/${a.id}/decline`));
  const answer = (p, yes) => run(() => act('POST', `/plans/${p.planId}/answer`, { bookingId: p.bookingId, yes }));
  return (
    <Page id="alerts" back="/" title="Alerts" lead={countOf(waiting) ? '' : 'Nobody needs an answer from you now.'}>
      <Problem error={problem} />
      {waiting.admin.length > 0 && (
        <section>
          <h2>You are an admin</h2>
          <Row
            to="/admin"
            picture={<Pin name="user" />}
            title={`${waiting.admin.length} ${waiting.admin.length === 1 ? 'thing needs' : 'things need'} your decision`}
            note={[
              ['problems', 'Loan problems'],
              ['reports', 'Reports'],
              ['items', 'New items'],
            ]
              .filter(([kind]) => home.admin[kind])
              .map(([kind, name]) => `${name}: ${home.admin[kind]}`)
              .join('. ')}
          />
        </section>
      )}
      {waiting.mine.map((ask) => (
        <section key={ask.id}>
          <h2>Your request</h2>
          <Row
            to="/request"
            picture={<Sticker item={ask.item} />}
            title={
              ask.offers.length
                ? `${ask.offers[0].person} has ${an(ask.item)} for you`
                : `Do you still need ${an(ask.item)}?`
            }
            note="Please answer"
          />
        </section>
      ))}
      {waiting.pickups.length > 0 && (
        <section>
          <h2>Did you meet?</h2>
          {waiting.pickups.map((b) => (
            <Row
              key={b.id}
              to={`/booking/${b.id}`}
              picture={<Sticker item={b.item} />}
              note={`Please answer by ${timeIn(b.collectBy)}`}
              title={
                home.lending.includes(b)
                  ? `Did you give ${b.person} your ${lower(b.item)}?`
                  : `Do you have ${b.person}’s ${lower(b.item)}?`
              }
            />
          ))}
        </section>
      )}
      {waiting.asks.length > 0 && (
        <section className="stack">
          <h2>They need your item now</h2>
          {waiting.asks.map((a) => (
            <Card
              key={a.id}
              item={a.item}
              title={question(a)}
              text={sentences(
                nowFor(a),
                a.keep && 'They can keep it',
                a.model,
                a.quiet && `They asked at ${time(a.sentAt)}`,
              )}
              note={a.note}
            >
              <Go onClick={() => go(`/help/${a.id}/place`)}>Yes, I’m near</Go>
              <Go plain disabled={busy} onClick={() => decline(a)}>
                Not now
              </Go>
            </Card>
          ))}
        </section>
      )}
      {waiting.plans.length > 0 && (
        <section className="stack">
          <h2>An item is late. Can this work?</h2>
          {waiting.plans.map((p) => (
            <Card
              key={`${p.planId}-${p.bookingId}-${p.role}`}
              item={p.item}
              note={p.role === 'borrower' ? p.itemNote : p.note}
              title={
                p.role === 'owner'
                  ? `Can you lend your ${lower(p.item)} to a student?`
                  : p.toHelpSomeone
                    ? `Take another ${lower(p.item)}, so another student can have yours?`
                    : `Your ${lower(p.item)} is not available. Take another one?`
              }
              text={sentences(span(p.starts, p.ends), p.model, `Please answer by ${timeIn(p.answerBy)}`)}
            >
              <Go disabled={busy} onClick={() => answer(p, true)}>
                Yes
              </Go>
              <Go plain disabled={busy} onClick={() => answer(p, false)}>
                No
              </Go>
            </Card>
          ))}
        </section>
      )}
      {waiting.bookings.length > 0 && (
        <section>
          <h2>Requests for later</h2>
          {waiting.bookings.map((b) => (
            <Row
              key={b.id}
              to={`/booking/${b.id}`}
              picture={<Sticker item={b.item} />}
              title={b.confirmed ? `Is your yes to ${b.person} still OK?` : `Someone wants your ${lower(b.item)}`}
              note={span(b.starts, b.ends)}
            />
          ))}
        </section>
      )}
      {waiting.returns.length > 0 && (
        <section>
          <h2>Did it come back?</h2>
          {waiting.returns.map((b) => (
            <Row
              key={b.id}
              to={`/booking/${b.id}`}
              picture={<Sticker item={b.item} />}
              title={`Your ${lower(b.item)}`}
              note={`${b.person} says that they returned it`}
            />
          ))}
        </section>
      )}
      {home.openRequests > 0 && (
        <section>
          <h2>Can you help someone else?</h2>
          <OpenRow n={home.openRequests} />
        </section>
      )}
    </Page>
  );
}

// What everyone on the campus can see. We send no alert for these, so nobody is disturbed.
const LOOK_AGAIN_MS = 10_000;
export function OpenRequests() {
  const { home, send } = useData(),
    [list, setList] = useState(null),
    [problem, setProblem] = useState(null);
  useEffect(() => {
    const look = () =>
      send('GET', '/open-requests')
        .then((found) => {
          setList(found);
          setProblem(null);
        })
        .catch(setProblem);
    look();
    const timer = setInterval(look, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [send, home]);
  return (
    <Page
      id="needs"
      back="/"
      title="Open requests"
      lead={
        list?.length
          ? 'People need these now. If you have one, offer it. They choose.'
          : list
            ? 'Nobody needs anything at this moment.'
            : ''
      }
    >
      <Problem error={problem} />
      {!list && !problem && (
        <p className="empty" role="status">
          Loading…
        </p>
      )}
      <div className="stack">
        {list?.map((a) =>
          a.mine === 'offered' ? (
            <Row
              key={a.id}
              to={`/help/${a.id}`}
              picture={<Sticker item={a.item} />}
              title={fullName(a)}
              note="You offered yours. We wait for their answer"
            />
          ) : (
            <Card
              key={a.id}
              item={a.item}
              title={`${a.place ? `At ${thePlace(placeName(a.place))}: ` : ''}${a.item}`}
              note={a.note}
              text={`${nowFor(a)}.${a.model ? ` ${a.model}.` : ''} Asked at ${time(a.askedAt)}.`}
            >
              <Go onClick={() => go(`/help/${a.id}/place`)}>I have this</Go>
              <Go plain onClick={() => go(`/help/${a.id}`)}>
                See more
              </Go>
            </Card>
          ),
        )}
      </div>
    </Page>
  );
}

// Why a request is not open for me any more. "Sorted" only when the borrower really has the item.
const OVER = {
  matched: ['Sorted, thanks!', 'Someone else was faster. You don’t need to do anything.'],
  cancelled: ['They don’t need it any more', 'The request was ended. Thank you for looking.'],
  expired: ['This request has ended', 'They stopped looking, or asked for something else.'],
  offered: [
    'Thank you! We asked them',
    'They decide if they want yours. We tell you when they answer. You don’t need to wait there.',
  ],
  refused: ['They don’t need yours', 'Maybe they found another one. Thank you for offering.'],
};
const Over = ({ why }) => (
  <Page id={`over-${why}`} back="/" title={OVER[why][0]} lead={OVER[why][1]}>
    <div className="end">
      <Go onClick={() => go('/')}>OK</Go>
    </div>
  </Page>
);

// One request: look at it, say yes, and agree on the place. An old alert opens it too, so we ask the server what
// became of it.
export function Help({ id, start }) {
  const { home, act, send } = useData(),
    { run, busy, problem } = useAction();
  const open = home.incoming.find((a) => a.id === id),
    [first] = useState(open),
    [seen, setSeen] = useState(null),
    [step, setStep] = useState(start === 'place' ? 'place' : 'look');
  const gone = !open && !busy,
    booking = home.lending.find((b) => b.askId === id);
  useEffect(() => {
    if (gone)
      send('GET', `/asks/${id}`)
        .then(setSeen)
        .catch(() => setSeen({ status: 'expired' }));
  }, [gone, id, send]);
  const yes = (place) =>
    run(async () => {
      const { accepted, offered, reason, bookingId } = await act('POST', `/asks/${id}/accept`, { place });
      if (accepted) go(`/booking/${bookingId}`, { replace: true });
      else setStep(offered ? 'offered' : reason);
    });
  const ask = open ?? seen ?? first; // it can close while I look at it
  const no = () =>
    run(async () => {
      if (open) await act('POST', `/asks/${id}/decline`);
      go(ask.asked === false ? '/needs' : '/alerts', { replace: true });
    });
  useEffect(() => {
    if (booking) go(`/booking/${booking.id}`, { replace: true });
  }, [booking]);

  if (booking) return null;
  if (OVER[step]) return <Over why={step} />;
  if (gone && !seen) return null;
  if (gone && ['offered', 'refused'].includes(seen.mine)) return <Over why={seen.mine} />;
  const ended = gone && seen.openToOffers; // it ended without an item, so they may still be happy to get one
  if (gone && seen.status !== 'open' && !ended) return <Over why={seen.status} />;
  if (step === 'place') return <Meet ask={ask} onYes={yes} busy={busy} problem={problem} />;
  const notAsked = ask.asked === false; // I saw it in the open requests
  return (
    <Page
      id="lend"
      back={notAsked ? '/needs' : '/alerts'}
      title={
        notAsked ? `Can you lend ${an(ask.item)}?` : ended ? `Someone needed your ${lower(ask.item)}` : question(ask)
      }
      stage={<ItemStage item={ask.item} />}
      above={ask.listed !== false && <p className="badge yes">You listed this</p>}
      lead={ended ? 'Nobody lent them one, and the request ended. If you can help, we ask if they still need it.' : ''}
    >
      <Facts
        rows={[
          ['Item', fullName(ask)],
          ['When', ended ? '' : nowFor(ask)],
          ['Asked at', ask.quiet && time(ask.sentAt)],
          ['Meet at', ask.place],
        ]}
      />
      <Quote>{ask.note}</Quote>
      <p className="empty">
        {ask.keep && 'They can keep it, so it does not come back. '}
        {notAsked ? 'You see the name after they take your offer.' : 'You see the name after you say yes.'} {ask.reason}
      </p>
      <TextButton onClick={() => go(`/report-request/${ask.id}`)}>Report this request</TextButton>
      <div className="end">
        <Problem error={problem} />
        <Go onClick={() => setStep('place')}>
          {ended ? 'I can still help' : notAsked ? 'I have this' : 'Yes, I’m near'}
        </Go>
        <Go plain disabled={busy} onClick={no}>
          Not now
        </Go>
      </div>
    </Page>
  );
}

function Meet({ ask, onYes, busy, problem }) {
  const [place, setPlace] = useState(() => readPlace(ask.place)),
    { map, choose } = usePlaceMap(place, setPlace);
  return (
    <Page
      id="place"
      back={ask.asked === false ? '/needs' : '/alerts'}
      title="Where will you meet?"
      lead={ask.place ? `They asked for ${thePlace(placeName(ask.place))}. Keep it, or choose a different place.` : ''}
      stage={map}
    >
      <PlaceFields place={place} onChange={setPlace} choose={choose} />
      {ask.listed === false && (
        <p className="empty">
          We also add {an(ask.item)} to My items, so people can ask you again. You can remove it there.
        </p>
      )}
      <TextButton onClick={() => go(`/report-request/${ask.id}`)}>Report this request</TextButton>
      <div className="end">
        <Problem error={problem} />
        <Go disabled={busy} onClick={() => onYes(placeText(place))}>
          {busy ? 'Sending…' : ask.asked === false ? 'Offer mine' : ask.keep ? 'Give it' : 'Lend it'}
        </Go>
      </div>
    </Page>
  );
}
