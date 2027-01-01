// One loan, from the yes to the return. The borrower and the owner each see their own side.
import { useEffect, useRef, useState } from 'react';
import { driveBus, route } from '../art/route.js';
import { Scene } from '../art/Scene.jsx';
import { fullName, placeText, readPlace } from '../catalog.js';
import { useAction, useData } from '../data.jsx';
import { day, lasts, lower, span, thePlace, time, timeIn } from '../format.js';
import { go } from '../router.js';
import {
  Facts,
  Field,
  Go,
  ItemStage,
  Page,
  PlaceFields,
  Problem,
  Quote,
  SureButton,
  TextButton,
  usePlaceMap,
} from '../ui.jsx';

export function Booking({ id, step }) {
  const { borrowing, lending, past } = useData().home,
    find = (list) => list.find((b) => b.id === id);
  const meeting = find([...borrowing, ...lending]);
  if (step === 'place' && meeting) return <ChangePlace b={meeting} />;
  if (find(borrowing)) return <Borrowing b={find(borrowing)} />;
  if (find(lending)) return <Lending key={find(lending).status} b={find(lending)} />;
  if (find(past)) return <Past b={find(past)} />;
  return (
    <Page
      id="missing"
      back="/activity"
      title="This booking is closed"
      lead="It was cancelled, or it moved to another person. Your open bookings are in Activity."
    >
      <div className="end">
        <Go onClick={() => go('/activity')}>Open Activity</Go>
      </div>
    </Page>
  );
}

// Actions on one booking: do("confirm", { place }).
function useBooking(b) {
  const { act } = useData(),
    action = useAction();
  return {
    ...action,
    does: (what, body, then) =>
      action.run(async () => {
        const answer = await act('POST', `/bookings/${b.id}/${what}`, body ?? {});
        then?.(answer);
        return answer;
      }),
  };
}

const meet = (b) => (b.place ? thePlace(b.place) : b.room ? `room ${b.room}` : '');
const SOON = 15 * 60_000; // the same as the reminder on the server
const report = (b) => (
  <TextButton onClick={() => go(`/report/${b.personId}/${encodeURIComponent(b.person)}`)}>Report {b.person}</TextButton>
);

// The bus stops at each step. It moves only when the step changes. A new time or place only changes the words.
function Route({ b, at }) {
  const shown = useRef(null);
  useEffect(() => {
    shown.current = at;
  }, [at]);
  const steps = b.keep ? ['Pick it up', 'Keep it'] : ['Pick it up', 'Use it', 'Give it back', 'Done'],
    last = steps.length;
  // The time of a request for now counts from the pickup, so before that there is no end time.
  const until =
    b.askId && b.status === 'held'
      ? `For ${lasts(Math.round((new Date(b.ends) - new Date(b.starts)) / 60_000))}`
      : `Until ${timeIn(b.ends)}`;
  const notes = at === last ? [] : [`By ${timeIn(b.collectBy ?? b.ends)}`, ...(b.keep ? [] : [until, b.place])];
  const stops = [[`${b.person} said yes`, ''], ...steps.map((name, i) => [name, notes[i] ?? ''])];
  return (
    <Scene
      scene={`${b.id}-${at}-${notes}`}
      className="stage route"
      html={route(stops, at)}
      play={(el) => driveBus(el, shown.current === at ? at : Math.max(0, at - 1), at, stops.length)}
    />
  );
}

// The chat, from the yes until the item is back. The buttons are quick messages, and people can write their own
// words too.
// Both can also suggest another meeting place, and the other person must agree to it.
const HERE = 'I am here',
  QUICK = [
    ['coming', 'I am on my way'],
    ['late', 'I am 10 minutes late', 'The pickup waits 10 minutes longer'],
    ['here', HERE],
  ],
  RETURNING = [['returning', 'I am coming to return it']];
const TEXT_MAX = 300; // the same as on the server
const WORDS = {
  message: (text) => text,
  place_asked: (place) => `Can we meet at ${thePlace(place)}?`,
  place_agreed: (place) => `Yes, let’s meet at ${thePlace(place)}.`,
  place_kept: () => 'No, let’s keep the old place.',
};

function Contact({ b, quick = QUICK }) {
  const { does, busy, problem } = useBooking(b),
    [text, setText] = useState(''),
    list = useRef(null),
    asksMe = b.newPlace && !b.newPlaceMine;
  const sent = b.chat.filter((m) => m.mine && m.what === 'message').map((m) => m.text);
  // Someone who is there is not on the way.
  const left = sent.includes(HERE) ? [] : quick.filter(([, words]) => !sent.includes(words));
  // Their open question is the card with the two buttons, so the list doesn't show it a second time.
  const open = asksMe && b.chat.findLast((m) => !m.mine && m.what === 'place_asked'),
    chat = b.chat.filter((m) => m !== open && !(m.what === 'out' && m === b.chat[0]));
  const newest = chat.at(-1)?.id;
  useEffect(() => {
    list.current?.scrollTo(0, list.current.scrollHeight);
  }, [newest]); // the newest message is always in view
  const send = (event) => {
    event.preventDefault();
    if (text.trim()) does('message', { text: text.trim() }, () => setText(''));
  };
  return (
    <section className="contact" aria-label={`Messages with ${b.person}`}>
      <h2>Messages with {b.person}</h2>
      {chat.length > 0 && (
        <ol className="chat" role="log" tabIndex={0} ref={list}>
          {chat.map((m) =>
            m.what === 'out' ? (
              <li key={m.id} className="divider">
                {b.keep ? 'Handed over' : 'Picked up'}, {time(m.at)}
              </li>
            ) : (
              <li key={m.id} className={m.mine ? 'mine' : undefined}>
                <small>
                  {m.mine ? 'You' : b.person}, {time(m.at)}
                </small>
                <p>{WORDS[m.what](m.text)}</p>
              </li>
            ),
          )}
        </ol>
      )}
      {asksMe && (
        <div className="card">
          <p>
            <b>
              {b.person} asks: can we meet at {thePlace(b.newPlace)}?
            </b>
          </p>
          <div className="two">
            <Go disabled={busy} onClick={() => does('place/answer', { place: b.newPlace, yes: true })}>
              Yes, OK
            </Go>
            <Go plain disabled={busy} onClick={() => does('place/answer', { place: b.newPlace, yes: false })}>
              Keep the old place
            </Go>
          </div>
        </div>
      )}
      {b.newPlace && b.newPlaceMine && <p className="empty">Until {b.person} agrees, the old place stays.</p>}
      {left.length > 0 && (
        <div className="say">
          {left.map(([kind, words, note]) => (
            <button type="button" key={kind} disabled={busy} onClick={() => does('message', { kind })}>
              {words}
              {note && <small>{note}</small>}
            </button>
          ))}
        </div>
      )}
      <form className="write" onSubmit={send}>
        <input
          aria-label={`Message to ${b.person}`}
          placeholder="Write a message"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={TEXT_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="go" disabled={busy || !text.trim()}>
          Send
        </button>
      </form>
      <p className="empty">
        We delete the messages when this ends. An admin can read them only after a report or a problem.
      </p>
      <Problem error={problem} />
      <TextButton onClick={() => go(`/booking/${b.id}/place`)}>Meet at another place</TextButton>
    </section>
  );
}

function ChangePlace({ b }) {
  const { does, busy, problem } = useBooking(b),
    [place, setPlace] = useState(() => readPlace(b.place)),
    { map, choose } = usePlaceMap(place, setPlace),
    back = `/booking/${b.id}`;
  return (
    <Page
      id="place"
      back={back}
      title="Where do you want to meet?"
      lead={`We ask ${b.person} first. Until they agree, the old place stays.`}
      stage={map}
    >
      <PlaceFields place={place} onChange={setPlace} choose={choose} />
      <div className="end">
        <Problem error={problem} />
        <Go
          disabled={busy}
          onClick={() => does('place', { place: placeText(place) }, () => go(back, { replace: true }))}
        >
          Ask {b.person}
        </Go>
      </div>
    </Page>
  );
}

// The time for the code is over. Maybe they met and forgot the code, so we ask both of them.
// If they are still on the way, the code, the messages and the place keep working.
function DidYouMeet({ b, lent, does, busy, problem, children }) {
  const item = lower(b.item),
    by = timeIn(b.collectBy),
    answer = (yes) => does('handed-over', { yes });
  if (b.myHandover !== null)
    return (
      <Page
        id="met-wait"
        back="/activity"
        tab="/activity"
        stage={<ItemStage item={b.item} />}
        title={`We asked ${b.person} too`}
        lead={
          b.myHandover
            ? `Without an answer by ${by}, ${b.keep ? 'we close this' : 'the loan starts'}.`
            : `Without an answer by ${by}, we cancel this pickup.`
        }
      >
        <div className="end">
          <Problem error={problem} />
          {report(b)}
        </div>
      </Page>
    );
  return (
    <Page
      id="met"
      back="/activity"
      tab="/activity"
      stage={<ItemStage item={b.item} />}
      title={lent ? `Did you give ${b.person} your ${item}?` : `Do you have ${b.person}’s ${item}?`}
      lead={`${b.ownerGave ? `${b.person} says that you have it.` : 'Nobody typed the code.'} Please answer by ${by}.`}
    >
      <div className="end answers">
        <Problem error={problem} />
        <Go disabled={busy} onClick={() => answer(true)}>
          {lent ? 'Yes, I gave it' : 'Yes, I have it'}
        </Go>
        {!b.waitedMore && !b.ownerGave && (
          <Go plain disabled={busy} onClick={() => does('still-meeting')}>
            Not yet, we still meet
          </Go>
        )}
        <Go plain disabled={busy} onClick={() => answer(false)}>
          {lent ? 'No, cancel the pickup' : 'No, I don’t have it'}
        </Go>
      </div>
      {children}
      {!b.ownerGave && <Contact b={b} />}
    </Page>
  );
}

const Code = ({ b }) => (
  <div className="code">
    <span>Tell {b.person} this code when you see the item</span>
    <strong>{b.code}</strong>
  </div>
);

function Borrowing({ b }) {
  const { does, busy, problem } = useBooking(b),
    item = fullName(b);
  const cancel = (
    <SureButton
      disabled={busy}
      ask={`Cancel this ${b.confirmed ? 'booking' : 'request'}?`}
      why={b.confirmed && !b.looking && `We tell ${b.person}.`}
      sure="Yes, cancel it"
      onSure={() => does('cancel', null, () => go('/activity'))}
    >
      {b.started ? 'I don’t need it any more' : b.confirmed ? 'Cancel this booking' : 'Cancel this request'}
    </SureButton>
  );
  const note = b.itemNote && (
    <div className="note">
      <p className="empty">{b.person}’s description:</p>
      <Quote>{b.itemNote}</Quote>
    </div>
  );

  if (b.status === 'held' && (!b.started || !b.confirmed || b.looking))
    return (
      <Page
        id="booked"
        back="/activity"
        stage={<ItemStage item={b.item} />}
        title={
          b.looking
            ? b.started
              ? `The ${lower(b.item)} is not back yet`
              : 'We are looking for another one'
            : !b.confirmed
              ? 'We asked the owner'
              : `${b.person} said yes`
        }
        lead={
          b.looking && b.started
            ? `The last person still has it. When it is back, your code appears here. After ${timeIn(b.collectBy)}, we ask other people.`
            : b.looking
              ? 'The first one is not available. We keep your time, and we ask you before anything changes.'
              : !b.confirmed
                ? `If they say no, or do not answer by ${timeIn(b.answerBy)}, we tell you. You see who it is after the yes.`
                : b.unsure
                  ? `${b.person} did not answer our last question, so this is not certain. Your booking stays.`
                  : 'Your code appears here when it starts.'
        }
      >
        <Facts
          rows={[
            ['Item', item],
            [day(b.starts), span(b.starts, b.ends).replace(/^\w+, .*?, (?=\d)|^Tomorrow, /, '')],
            ['Meet at', b.place],
          ]}
        />
        <Quote>{b.note}</Quote>
        {b.confirmed && !b.looking && (
          <>
            {note}
            <Contact b={b} quick={[]} />
          </>
        )}
        <div className="end">
          <Problem error={problem} />
          {cancel}
        </div>
      </Page>
    );
  if (b.status === 'held' && b.handoverAsked)
    return (
      <DidYouMeet b={b} does={does} busy={busy} problem={problem}>
        {!b.ownerGave && <Code b={b} />}
      </DidYouMeet>
    );
  if (b.status === 'held')
    return (
      <Page
        id="trip"
        back="/activity"
        tab="/activity"
        stage={<Route b={b} at={1} />}
        title={`Meet ${b.person}${meet(b) && ` at ${meet(b)}`}`}
        lead={`${item}. Pick it up by ${timeIn(b.collectBy)}.${b.keep ? ' You can keep it.' : ''}`}
      >
        <Code b={b} />
        {note}
        <Contact b={b} />
        <div className="end">
          <Problem error={problem} />
          <SureButton
            disabled={busy}
            ask="Ask someone else?"
            why={`This ends the pickup with ${b.person}.`}
            sure="Yes, ask someone else"
            onSure={() => does('fell-through', null, () => go('/request'))}
          >
            {b.person} isn’t there
          </SureButton>
          {cancel}
          {report(b)}
        </div>
      </Page>
    );
  if (b.status === 'disputed')
    return (
      <Page
        id="trip"
        back="/activity"
        stage={<ItemStage item={b.item} />}
        title="An admin looks at the problem"
        lead={`This is about ${b.person}’s ${lower(b.item)}. You can borrow again when the problem is settled.`}
      />
    );
  const late = b.status === 'late',
    near = late || new Date(b.ends) - Date.now() < SOON;
  return (
    <Page
      id="trip"
      back="/activity"
      tab="/activity"
      stage={<Route b={b} at={near || b.saysReturned ? 3 : 2} />}
      title={
        b.saysReturned
          ? `Waiting for ${b.person}`
          : late
            ? 'Please give it back now'
            : near
              ? `Give it back by ${timeIn(b.ends)}`
              : `It’s yours until ${timeIn(b.ends)}`
      }
      lead={
        b.saysReturned
          ? `${b.person} must confirm that the item is back. Without an answer, we close the loan after 24 hours. You can borrow again now.`
          : [
              near
                ? `Meet ${b.person}${meet(b) && ` at ${meet(b)}`}. ${b.person} confirms it in the app.`
                : 'We remind you 15 minutes before.',
              late && 'You can borrow again after that.',
            ]
              .filter(Boolean)
              .join(' ')
      }
    >
      {note}
      <Contact b={b} quick={b.saysReturned ? [] : RETURNING} />
      <div className="end">
        <Problem error={problem} />
        {!b.saysReturned && (
          <SureButton
            className={near ? 'go' : 'plain'}
            disabled={busy}
            ask={`Did you return ${b.person}’s ${lower(b.item)}?`}
            why={`${b.person} then confirms that it is back.`}
            sure="Yes, I returned it"
            no="Not yet"
            onSure={() => does('says-returned')}
          >
            I returned it
          </SureButton>
        )}
        <Go plain onClick={() => go(`/problem/${b.id}`)}>
          Report a problem
        </Go>
      </div>
    </Page>
  );
}

function Lending({ b }) {
  const { does, busy, problem } = useBooking(b),
    item = fullName(b),
    stage = <ItemStage item={b.item} />;
  const cannot = (text) => (
    <SureButton
      disabled={busy}
      ask={b.confirmed ? `Tell ${b.person} that you can’t ${b.keep ? 'give' : 'lend'} it?` : 'Say no to this request?'}
      sure={b.confirmed ? 'Yes, tell them' : 'Yes, say no'}
      onSure={() => does('fell-through', null, () => go('/activity'))}
    >
      {text}
    </SureButton>
  );
  const facts = (
    <Facts
      rows={[
        ['Item', item],
        ['When', span(b.starts, b.ends)],
        ['Meet at', b.place],
      ]}
    />
  );

  if (b.status === 'held' && !b.confirmed)
    return <Answer b={b} does={does} busy={busy} problem={problem} cannot={cannot} />;
  if (b.status === 'held' && !b.started)
    return (
      <Page
        id="lending"
        back="/activity"
        stage={stage}
        title={b.stillOk ? 'Is this still OK?' : `${b.person} comes ${timeIn(b.starts).replace(/^(?=\d)/, 'at ')}`}
        lead={
          b.stillOk
            ? `${b.person} comes for your ${lower(b.item)} soon.`
            : 'You will type a code when you hand it over.'
        }
      >
        {facts}
        <Quote>{b.note}</Quote>
        <Contact b={b} quick={[]} />
        <div className="end">
          <Problem error={problem} />
          {b.stillOk && (
            <Go disabled={busy} onClick={() => does('confirm')}>
              Yes, still OK
            </Go>
          )}
          {cannot('I can’t lend it')}
        </div>
      </Page>
    );
  if (b.status === 'held' && b.handoverAsked)
    return (
      <DidYouMeet b={b} lent does={does} busy={busy} problem={problem}>
        <CodeForm b={b} />
      </DidYouMeet>
    );
  if (b.status === 'held') return <HandOver b={b} problem={problem} stage={stage} cannot={cannot} />;
  if (b.status === 'disputed')
    return (
      <Page
        id="lending"
        back="/activity"
        stage={stage}
        title="An admin looks at the problem"
        lead={`This is about your ${lower(b.item)}, which ${b.person} borrowed.`}
      />
    );

  const late = b.status === 'late';
  return (
    <Page
      id="lending"
      back="/activity"
      tab="/activity"
      stage={stage}
      title={
        b.saysReturned
          ? `Do you have your ${lower(b.item)}?`
          : late
            ? `Your ${lower(b.item)} is late`
            : `${b.person} has your ${lower(b.item)}`
      }
      lead={
        b.saysReturned
          ? `${b.person} says that they returned it.`
          : `It comes back${meet(b) && ` to ${meet(b)}`}, by ${timeIn(b.ends)}.` +
            (late ? ` We reminded ${b.person}.` : '')
      }
    >
      <Contact b={b} quick={[]} />
      <div className="end">
        <Problem error={problem} />
        <Go disabled={busy} onClick={() => does('returned')}>
          I got it back
        </Go>
        <Go plain onClick={() => go(`/problem/${b.id}`)}>
          {b.saysReturned ? 'No, I don’t have it' : 'Report a problem'}
        </Go>
      </div>
    </Page>
  );
}

// Someone wants to book my item for later. I say yes to the time, and to the place or another one.
function Answer({ b, does, busy, problem, cannot }) {
  const [place, setPlace] = useState(() => readPlace(b.place)),
    { map, choose } = usePlaceMap(place, setPlace);
  return (
    <Page
      id="answer"
      back="/alerts"
      stage={map}
      title={`Can you lend your ${lower(b.item)}?`}
      lead={`${span(b.starts, b.ends)}. Please answer by ${timeIn(b.answerBy)}. You see who it is after your yes.`}
    >
      <Facts
        rows={[
          ['Item', fullName(b)],
          ['They asked for', b.place],
        ]}
      />
      <Quote>{b.note}</Quote>
      <PlaceFields place={place} onChange={setPlace} choose={choose} />
      <div className="end">
        <Problem error={problem} />
        <Go disabled={busy} onClick={() => does('confirm', { place: placeText(place) })}>
          Yes, I can lend it
        </Go>
        {cannot('I can’t')}
      </div>
    </Page>
  );
}

// The owner types the code while the item is still in their hand. Then a record exists before the item is gone.
function CodeForm({ b }) {
  const { does, busy, problem } = useBooking(b),
    [code, setCode] = useState(''),
    [wrong, setWrong] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    const answer = await does('hand-over', { code });
    if (answer?.handedOver === false) {
      setCode('');
      setWrong(
        `That code is not correct. Ask ${b.person} to read it again. ` +
          `You have ${answer.attemptsLeft} ${answer.attemptsLeft === 1 ? 'try' : 'tries'} left.`,
      );
    }
  };
  return (
    <form className="form" onSubmit={submit}>
      <Field
        label={`Ask ${b.person} for the code`}
        className="digits"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]{4}"
        title="The 4 digits"
        required
        value={code}
        onChange={(e) => {
          setCode(e.target.value.replace(/\D/g, '').slice(0, 4));
          setWrong('');
        }}
        problem={wrong || problem?.message}
      />
      <button className="go" disabled={busy || code.length < 4}>
        Hand it over
      </button>
    </form>
  );
}

function HandOver({ b, stage, problem, cannot }) {
  return (
    <Page
      id="hand"
      back="/activity"
      stage={stage}
      title={`${b.person} is coming to you`}
      lead={`${b.place ? `${b.place}, by` : 'By'} ${time(b.collectBy)}. Type the code first, and then give the item.`}
    >
      <Quote>{b.note}</Quote>
      <CodeForm b={b} />
      <Contact b={b} />
      <div className="end">
        <Problem error={problem} />
        {cannot(`I can’t ${b.keep ? 'give' : 'lend'} it now`)}
        {report(b)}
      </div>
    </Page>
  );
}

function Past({ b }) {
  if (b.keep)
    return (
      <Page
        id="trip"
        back="/activity"
        tab="/activity"
        stage={b.lent ? <ItemStage item={b.item} /> : <Route b={b} at={2} />}
        title={b.lent ? `You helped ${b.person}` : 'It’s yours'}
        lead={b.lent ? `Thank you for giving a ${lower(b.item)}.` : 'You don’t need to return it.'}
      >
        <div className="end">
          <Go onClick={() => go('/')}>Borrow something</Go>
          {report(b)}
        </div>
      </Page>
    );
  if (b.status === 'lost')
    return (
      <Page
        id="past"
        back="/activity"
        title={`${b.item}: lost`}
        lead={`An admin marked it as lost.${b.lent ? '' : ' Talk to an admin before you borrow again.'}`}
      />
    );
  return (
    <Page
      id="trip"
      back="/activity"
      tab="/activity"
      stage={b.lent ? <ItemStage item={b.item} /> : <Route b={b} at={4} />}
      title={b.lent ? 'You have it back' : `Done. ${b.person} has it back.`}
      lead={b.lent ? `Thank you for lending your ${lower(b.item)} to ${b.person}.` : 'Thank you for bringing it back.'}
    >
      <div className="end">
        <Go onClick={() => go('/')}>Borrow something</Go>
        {report(b)}
      </div>
    </Page>
  );
}
