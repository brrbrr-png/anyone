// After asking: waiting for a yes, a late offer, the big yes, or the end.
import { useEffect } from 'react';
import { foundScene, playFound } from '../art/found.js';
import { Scene } from '../art/Scene.jsx';
import { actor, wait } from '../art/scenes.js';
import { board, search } from '../art/search.js';
import { fullName, hasColours, pictureOf } from '../catalog.js';
import { useAction, useData } from '../data.jsx';
import { an, lasts, people, placeName, thePlace } from '../format.js';
import { go } from '../router.js';
import { Facts, Go, ItemStage, Page, Problem, Quote, Row, SureButton, TextButton } from '../ui.jsx';

export function Request() {
  const { home } = useData(),
    { ask } = home,
    booking = home.borrowing.find((b) => b.askId === ask?.id);
  const away = !ask || ask.status === 'cancelled' ? '/' : booking ? `/booking/${booking.id}` : null;
  useEffect(() => {
    if (away) go(away, { replace: true });
  }, [away]);
  if (away) return null;
  if (ask.offers.length > 0) return <Offers ask={ask} />;
  if (ask.status === 'open') return ask.quiet ? <Quiet ask={ask} /> : <Waiting ask={ask} />;
  return <Nobody ask={ask} />;
}

// The search was only for one hostel. It can go on in the full campus.
const Widen = ({ ask, run, busy, plain, act }) =>
  ask.area ? (
    <Go plain={plain} disabled={busy} onClick={() => run(() => act('POST', `/asks/${ask.id}/widen`))}>
      Ask the full campus
    </Go>
  ) : null;

function Waiting({ ask }) {
  const { act } = useData(),
    { run, busy, problem } = useAction(),
    picture = pictureOf(ask.item);
  const cancel = () =>
    run(async () => {
      await act('POST', `/asks/${ask.id}/cancel`);
      go('/');
    });
  return (
    <Page
      id="wait"
      back="/"
      title={ask.round > 1 ? 'Asking more people' : `Asking ${people(ask.asked)}`}
      lead={
        ask.round > 1
          ? `We asked ${people(ask.asked)} until now. The first yes gets your request.`
          : 'We picked the ones who will probably say yes. The first yes gets your request.'
      }
      stage={
        <Scene
          scene={`${ask.id}-${ask.asked}`}
          className="stage tall"
          html={board(picture, ask.asked)}
          play={(el) => search(el, ask.asked)}
        />
      }
    >
      <p className="empty">
        {fullName(ask)}
        {!ask.consumable && `, for ${lasts(ask.minutes)}`}
        {ask.place && <>, at {thePlace(placeName(ask.place))}</>}.{' '}
        {ask.area && `We ask only people who live in ${ask.area}. `}You can close the app. If alerts are on, we tell you
        when someone says yes.
      </p>
      <Quote>{ask.note}</Quote>
      <div className="end">
        <Problem error={problem} />
        <Widen {...{ ask, run, busy, act }} plain />
        <SureButton
          disabled={busy}
          ask="Cancel this request?"
          sure="Yes, cancel it"
          no="No, keep asking"
          onSure={cancel}
        >
          Cancel request
        </SureButton>
      </div>
    </Page>
  );
}

const waiting = <Scene scene="nobody" className="stage" html={actor('waiting')} play={wait} />;

// Nobody said yes yet, but the request goes on. After two hours we ask if they still need it.
function Quiet({ ask }) {
  const { act } = useData(),
    { run, busy, problem } = useAction(),
    item = an(ask.item);
  const end = () =>
    run(async () => {
      await act('POST', `/asks/${ask.id}/cancel`);
      go('/');
    });
  return (
    <Page
      id={ask.stillAsked ? 'still' : 'quiet'}
      back="/"
      title={ask.stillAsked ? `Do you still need ${item}?` : 'Your request stays open'}
      stage={waiting}
      lead={
        ask.stillAsked
          ? 'Without an answer, we end your request soon.'
          : (ask.asked ? 'Nobody said yes yet.' : `Nobody ${ask.area ? `in ${ask.area} ` : ''}has ${item} free now.`) +
            ' If someone can help later, we tell you. You can close the app.'
      }
    >
      <Facts
        rows={[
          ['Item', fullName(ask)],
          ['We asked', ask.asked > 0 && people(ask.asked)],
          ['Meet at', ask.place],
          ['We ask', ask.area && `Only people in ${ask.area}`],
        ]}
      />
      <Quote>{ask.note}</Quote>
      {!ask.stillAsked && <p className="empty">To ask for something else, end this request first.</p>}
      <div className="end">
        <Problem error={problem} />
        {ask.stillAsked && (
          <Go disabled={busy} onClick={() => run(() => act('POST', `/asks/${ask.id}/keep`))}>
            Yes, keep looking
          </Go>
        )}
        <Widen {...{ ask, run, busy, act }} plain={ask.stillAsked} />
        <SureButton disabled={busy} ask="End this request?" sure="Yes, end it" no="No, keep it open" onSure={end}>
          {ask.stillAsked ? 'No, end it' : 'I don’t need it any more'}
        </SureButton>
      </div>
    </Page>
  );
}

// Someone said yes late. They wait for our answer, so nobody walks to a meeting for nothing.
function Offers({ ask }) {
  const { act } = useData(),
    { run, busy, problem } = useAction(),
    [first, ...others] = ask.offers;
  const answer = (offer, yes) => run(() => act('POST', `/asks/${ask.id}/offer`, { helperId: offer.helperId, yes }));
  return (
    <Page
      id="offers"
      back="/"
      title={`${first.person} has ${an(ask.item)} for you`}
      lead="Do you still need it?"
      stage={<ItemStage item={ask.item} />}
    >
      <Facts
        rows={[
          ['Item', fullName(ask)],
          ['Meet at', first.place],
        ]}
      />
      <div className="end">
        <Problem error={problem} />
        <Go disabled={busy} onClick={() => answer(first, true)}>
          Yes, I still need it
        </Go>
        <Go plain disabled={busy} onClick={() => answer(first, false)}>
          No, thanks
        </Go>
      </div>
      <TextButton onClick={() => go(`/report/${first.helperId}/${encodeURIComponent(first.person)}`)}>
        Report {first.person}
      </TextButton>
      {others.length > 0 && (
        <section>
          <h2>They can help too</h2>
          {others.map((o) => (
            <Row key={o.helperId} title={o.person} note={o.place} onClick={() => answer(o, true)} />
          ))}
        </section>
      )}
    </Page>
  );
}

function Nobody({ ask }) {
  const missed = ask.status === 'matched';
  return (
    <Page
      id="nobody"
      back="/"
      title={missed ? 'The pickup did not happen' : 'Your request has ended'}
      lead={
        missed
          ? `You can ask again for ${an(ask.item)}.`
          : `Nobody had ${an(ask.item)} for you in time. If you still need it, ask again` +
            (ask.model ? `, or choose “Any ${hasColours(ask.item) ? 'colour' : 'one'}”.` : '.')
      }
      stage={waiting}
    >
      <Quote>{ask.note}</Quote>
      <div className="end">
        <Go onClick={() => go(`/ask/${ask.typeId}`)}>{ask.consumable ? 'Ask again' : 'Ask again, now or for later'}</Go>
        <Go plain onClick={() => go('/')}>
          Find something else
        </Go>
      </div>
    </Page>
  );
}

// The big picture, once for each yes. It ends by itself.
export function Found({ booking, onDone }) {
  return (
    <main className="found-page">
      <Scene
        scene={booking.id}
        html={foundScene(booking.person, fullName(booking))}
        play={(el) => {
          const film = playFound(el, pictureOf(booking.item), onDone);
          return () => film.kill();
        }}
      />
      <button type="button" className="text skip" onClick={onDone}>
        Continue
      </button>
    </main>
  );
}
