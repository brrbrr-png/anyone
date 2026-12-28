// Everything that waits for my yes or no.
import { useState } from 'react';
import { Drawing } from '../art/Scene.jsx';
import { pictureOf, placeText, readPlace } from '../catalog.js';
import { countOf, useAction, useData, waitingForMe } from '../data.jsx';
import { lasts, lower, placeName, span, thePlace, time } from '../format.js';
import { go } from '../router.js';
import { Facts, Go, ItemStage, Page, PlaceFields, Problem, Quote, Row, Sticker, TextButton, usePlaceMap } from '../ui.jsx';

const question = (a) => `${a.place ? `At ${thePlace(placeName(a.place))}? ` : ''}Someone needs your ${lower(a.item)}`;

function Card({ item, title, text, note, children }) {
  return (
    <div className="alert"><Drawing name={pictureOf(item)} />
      <div><b>{title}</b><p>{text}</p><Quote>{note}</Quote></div><div className="two">{children}</div></div>
  );
}

export function Alerts() {
  const { home, act } = useData(), { run, busy, problem } = useAction(), waiting = waitingForMe(home);
  const decline = (a) => run(() => act('POST', `/asks/${a.id}/decline`));
  const answer = (p, yes) => run(() => act('POST', `/plans/${p.planId}/answer`, { bookingId: p.bookingId, yes }));
  return (
    <Page id="alerts" back="/" title="Alerts" lead={countOf(waiting) ? '' : 'Nobody needs an answer from you now.'}>
      <Problem error={problem} />
      {waiting.asks.length > 0 && <section className="stack"><h2>They need your item now</h2>
        {waiting.asks.map((a) => (
          <Card key={a.id} item={a.item} title={question(a)} text={`Now, for ${lasts(a.minutes)}.${a.model ? ` ${a.model}.` : ''}`} note={a.note}>
            <Go onClick={() => go(`/help/${a.id}`)}>Yes, I’m near</Go><Go plain disabled={busy} onClick={() => decline(a)}>Not now</Go></Card>))}
      </section>}
      {waiting.plans.length > 0 && <section className="stack"><h2>An item is late. Can this work?</h2>
        {waiting.plans.map((p) => (
          <Card key={`${p.planId}-${p.bookingId}-${p.role}`} item={p.item} note={p.role === 'borrower' ? p.itemNote : p.note}
            title={p.role === 'owner' ? `Can you lend your ${lower(p.item)} to ${p.person}?` : p.toHelpSomeone ? `Take ${p.person}’s ${lower(p.item)}, so another student can have yours?` : `Your ${lower(p.item)} is not available. Take ${p.person}’s?`}
            text={`${span(p.starts, p.ends)}.${p.model ? ` ${p.model}.` : ''} Please answer by ${time(p.answerBy)}.`}>
            <Go disabled={busy} onClick={() => answer(p, true)}>Yes</Go><Go plain disabled={busy} onClick={() => answer(p, false)}>No</Go></Card>))}
      </section>}
      {waiting.bookings.length > 0 && <section><h2>Bookings for later</h2>
        {waiting.bookings.map((b) => <Row key={b.id} to={`/booking/${b.id}`} picture={<Sticker item={b.item} />}
          title={b.confirmed ? `Is ${b.person}’s booking still OK?` : `${b.person} wants your ${lower(b.item)}`} note={span(b.starts, b.ends)} />)}
      </section>}
      {waiting.returns.length > 0 && <section><h2>Did it come back?</h2>
        {waiting.returns.map((b) => <Row key={b.id} to={`/booking/${b.id}`} picture={<Sticker item={b.item} />} title={`Your ${lower(b.item)}`} note={`${b.person} says that they returned it`} />)}
      </section>}
    </Page>
  );
}

// One request: look at it, say yes, and agree on the place.
export function Help({ id }) {
  const { home, act } = useData(), { run, busy, problem } = useAction();
  const [ask] = useState(() => home.incoming.find((a) => a.id === id)), [step, setStep] = useState('look');
  const open = home.incoming.some((a) => a.id === id);
  const yes = (place) => run(async () => {
    const { accepted, bookingId } = await act('POST', `/asks/${id}/accept`, { place });
    if (accepted) go(`/booking/${bookingId}`, { replace: true }); else setStep('late');
  });
  const no = () => run(async () => { await act('POST', `/asks/${id}/decline`); go('/alerts', { replace: true }); });

  if (!ask || step === 'late' || (!open && !busy)) return (
    <Page id="help" back="/" title="Sorted, thanks!" lead="Someone else was faster, or the request ended. You don’t need to do anything.">
      <div className="end"><Go onClick={() => go('/')}>OK</Go></div></Page>);
  if (step === 'place') return <Meet ask={ask} onYes={yes} busy={busy} problem={problem} />;
  return (
    <Page id="lend" back="/alerts" title={question(ask)} stage={<ItemStage item={ask.item} />} above={<p className="badge yes">You listed this</p>}>
      <Facts rows={[['Item', ask.model ?? ask.item], ['When', `Now, for ${lasts(ask.minutes)}`], ['Meet at', ask.place]]} />
      <Quote>{ask.note}</Quote>
      <p className="empty">You see the name after you say yes. {ask.reason}</p>
      <TextButton onClick={() => go(`/report-request/${ask.id}`)}>Report this request</TextButton>
      <div className="end"><Problem error={problem} />
        <Go onClick={() => setStep('place')}>Yes, I’m near</Go><Go plain disabled={busy} onClick={no}>Not now</Go></div>
    </Page>
  );
}

function Meet({ ask, onYes, busy, problem }) {
  const [place, setPlace] = useState(() => readPlace(ask.place)), { map, choose } = usePlaceMap(place, setPlace);
  return (
    <Page id="place" back="/alerts" title="Where will you meet?" lead={ask.place ? `They asked for ${thePlace(placeName(ask.place))}. Keep it, or choose a different place.` : ''} stage={map}>
      <PlaceFields place={place} onChange={setPlace} choose={choose} />
      <div className="end"><Problem error={problem} /><Go disabled={busy} onClick={() => onYes(placeText(place))}>{busy ? 'Sending…' : 'Lend it'}</Go></div>
    </Page>
  );
}
