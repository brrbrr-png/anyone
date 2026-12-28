// After asking: waiting for a yes, the big yes, or nobody.
import { useEffect } from 'react';
import { foundScene, playFound } from '../art/found.js';
import { Scene } from '../art/Scene.jsx';
import { actor, sad } from '../art/scenes.js';
import { board, search } from '../art/search.js';
import { pictureOf } from '../catalog.js';
import { useAction, useData } from '../data.jsx';
import { an, lasts, people, placeName, thePlace } from '../format.js';
import { go } from '../router.js';
import { Go, Page, Problem, Quote, SureButton } from '../ui.jsx';

export function Request() {
  const { home } = useData(), { ask } = home, booking = home.borrowing.find((b) => b.askId === ask?.id);
  const away = !ask || ask.status === 'cancelled' ? '/' : booking ? `/booking/${booking.id}` : null;
  useEffect(() => { if (away) go(away, { replace: true }); }, [away]);
  if (away) return null;
  if (ask.status === 'open') return <Waiting ask={ask} />;
  return <Nobody ask={ask} />;
}

function Waiting({ ask }) {
  const { act } = useData(), { run, busy, problem } = useAction(), picture = pictureOf(ask.item);
  const cancel = () => run(async () => { await act('POST', `/asks/${ask.id}/cancel`); go('/'); });
  return (
    <Page id="wait" back="/" title={ask.round > 1 ? 'Asking more people' : `Asking ${people(ask.asked)}`}
      lead={ask.round > 1 ? `We asked ${people(ask.asked)} until now. The first yes gets your request.` : 'We picked the ones who will probably say yes. The first yes gets your request.'}
      stage={<Scene scene={`${ask.id}-${ask.asked}`} className="stage tall" html={board(picture, ask.asked)} play={(el) => search(el, ask.asked)} />}>
      <p className="empty">{ask.model ?? ask.item}, for {lasts(ask.minutes)}{ask.place && <>, at {thePlace(placeName(ask.place))}</>}. You can close the app. If alerts are on, we tell you when someone says yes.</p>
      <Quote>{ask.note}</Quote>
      <div className="end"><Problem error={problem} /><SureButton disabled={busy} sure="Yes, cancel it" onSure={cancel}>Cancel request</SureButton></div>
    </Page>
  );
}

function Nobody({ ask }) {
  const missed = ask.status === 'matched';
  return (
    <Page id="nobody" back="/" title={missed ? 'The pickup did not happen' : 'Nobody is free now'}
      lead={missed ? `You can ask again for ${an(ask.item)}.` : ask.asked ? `We asked ${people(ask.asked)} for ${an(ask.item)}. Try again later${ask.model ? ', or choose “Any one”' : ''}.` : `Nobody has ${an(ask.item)} to lend at this moment. Try again later, or book it.`}
      stage={<Scene scene="nobody" className="stage" html={`<div class="peek">${actor('sad')}</div>`} play={(el) => { sad(el); }} />}>
      <Quote>{ask.note}</Quote>
      <div className="end"><Go onClick={() => go(`/ask/${ask.typeId}`)}>Ask again, or book it</Go><Go plain onClick={() => go('/')}>Find something else</Go></div>
    </Page>
  );
}

// The big picture, once for each yes. It ends by itself.
export function Found({ booking, onDone }) {
  return (
    <main className="found-page">
      <Scene scene={booking.id} html={foundScene(booking.person, booking.model || booking.item)}
        play={(el) => { const film = playFound(el, pictureOf(booking.item), onDone); return () => film.kill(); }} />
      <button type="button" className="text skip" onClick={onDone}>Continue</button>
    </main>
  );
}
