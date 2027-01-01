// Finding an item and asking for it, now or for later.
import { useEffect, useState } from 'react';
import { BUS } from '../art/route.js';
import { Drawing, Icon, Scene } from '../art/Scene.jsx';
import { actor, handover } from '../art/scenes.js';
import { firstPlace, fullName, GROUPS, hasColours, hintFor, placeId, placeText, POPULAR } from '../catalog.js';
import { useAction, useData } from '../data.jsx';
import { askWords, day, lower, span, time, timeIn } from '../format.js';
import { go } from '../router.js';
import { greeting } from '../storage.js';
import { OpenRow } from './Lend.jsx';
import {
  AreaField,
  Choices,
  Field,
  Go,
  ItemStage,
  NoteField,
  Page,
  PlaceFields,
  Problem,
  Row,
  Sticker,
  usePlaceMap,
} from '../ui.jsx';

const ItemRow = ({ type }) => (
  <Row
    to={`/ask/${type.id}`}
    title={type.name}
    picture={<Sticker item={type.name} color={GROUPS[type.group]?.color} />}
  />
);

// What is going on right now, so nobody has to search for it.
function Current({ home }) {
  const next = home.borrowing.find((b) => b.started && !b.saysReturned);
  const words =
    home.ask?.status === 'open'
      ? ['/request', fullName(home.ask), askWords(home.ask)]
      : next && [
          `/booking/${next.id}`,
          fullName(next),
          {
            held: next.handoverAsked
              ? 'Did you meet? Please open this'
              : `Meet ${next.person} by ${timeIn(next.collectBy)}`,
            out: `Yours until ${timeIn(next.ends)}`,
            late: 'Late. Please give it back',
            disputed: 'An admin looks at the problem',
          }[next.status],
        ];
  if (!words) return null;
  return (
    <button type="button" className="trip" onClick={() => go(words[0])}>
      <svg
        width="74"
        height="60"
        viewBox="-39 -38 78 66"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: BUS }}
      />
      <span>
        <b>{words[1]}</b>
        <small>{words[2]}</small>
      </span>
      <Icon name="chevron-right" />
    </button>
  );
}

export function Home() {
  const { home, types, loadTypes } = useData(),
    [word, setWord] = useState('');
  useEffect(loadTypes, [loadTypes]);
  const wanted = word.trim().toLowerCase();
  const found =
    wanted &&
    types?.filter((t) => t.name.toLowerCase().includes(wanted) || GROUPS[t.group]?.name.toLowerCase().includes(wanted));
  return (
    <Page
      id="home"
      tab="/"
      title="What do you need?"
      lead={greeting.read() && `Welcome back, ${home.me.name}.`}
      stage={<Scene scene="home" className="stage" html={actor('handover', '-6 0 372 236')} play={handover} />}
      intro={
        <>
          <label className="search">
            <Icon name="search" />
            <input
              type="search"
              aria-label="Search items"
              placeholder="Search all items"
              autoComplete="off"
              value={word}
              onChange={(e) => setWord(e.target.value)}
            />
          </label>
          <Current home={home} />
          {home.openRequests > 0 && <OpenRow n={home.openRequests} />}
        </>
      }
    >
      <div id="found">
        {!types ? (
          <p className="empty" role="status">
            Loading the items…
          </p>
        ) : found ? (
          <>
            {found.map((type) => (
              <ItemRow key={type.id} type={type} />
            ))}
            <p className="empty" role="status">
              {found.length ? '' : 'No item has this name. Try a shorter word, or look in a group.'}
            </p>
            {!found.length && <Row to="/suggest" title="Ask for a new item in the list" note="An admin adds it" />}
          </>
        ) : (
          <>
            <div className="groups">
              {Object.entries(GROUPS).map(([id, group]) => (
                <button type="button" key={id} onClick={() => go(`/group/${id}`)}>
                  <i style={{ background: group.color }}>
                    <Drawing name={group.picture} />
                  </i>
                  {group.name}
                </button>
              ))}
            </div>
            <h2 className="often">Borrowed most</h2>
            {POPULAR.map((name) => types.find((t) => t.name === name))
              .filter(Boolean)
              .map((type) => (
                <ItemRow key={type.id} type={type} />
              ))}
          </>
        )}
      </div>
    </Page>
  );
}

export function Group({ id }) {
  const { types } = useData(),
    group = GROUPS[id];
  return (
    <Page
      id="group"
      back="/"
      title={group.name}
      stage={
        <div className="stage small">
          <div className="hero-item" style={{ backgroundColor: group.color }}>
            <Drawing name={group.picture} />
          </div>
        </div>
      }
    >
      <div>
        {types
          ?.filter((t) => t.group === id)
          .map((type) => (
            <ItemRow key={type.id} type={type} />
          ))}
      </div>
    </Page>
  );
}

// ---------- Asking ----------

const ANY = 'any',
  OTHER = 'other';
const LENGTHS = [
  [30, '30 min'],
  [60, '1 hour'],
  [180, '3 hours'],
  [360, '6 hours'],
];
const HALF_HOUR = 30 * 60_000;
const nextHalfHour = () => Math.ceil((Date.now() + 60_000) / HALF_HOUR) * HALF_HOUR;
const startOfDay = (days) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
};
// The half hours of a day that are not over yet.
const startsOn = (days) =>
  Array.from({ length: 48 }, (_, i) => startOfDay(days) + i * HALF_HOUR).filter((t) => t >= nextHalfHour());

// Two steps: what and when, and then where. Both are here, so nothing is lost when someone goes back.
export function AskFlow({ typeId, step }) {
  const { home, types } = useData(),
    type = types?.find((t) => t.id === typeId);
  const [form, setForm] = useState(() => ({
    model: null,
    note: '',
    when: 'now',
    minutes: null,
    day: startsOn(0).length > 2 ? 0 : 1,
    from: null,
    hours: 2,
    place: firstPlace(placeId(home.me.spots[0] ?? '')),
    areaId: null,
  }));
  const change = (part) => setForm((old) => ({ ...old, ...part }));
  useEffect(() => {
    if (step === 'place' && form.when === 'now' && !form.minutes && !type?.consumable)
      go(`/ask/${typeId}`, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!types) return null;
  if (!type) return <Page id="missing" back="/" title="This item is not on the list" />;
  const starts = startsOn(form.day),
    from = starts.includes(form.from) ? form.from : (starts.find((t) => new Date(t).getHours() >= 14) ?? starts[0]);
  const props = { type, form: { ...form, from, to: from + form.hours * 3_600_000 }, change };
  return step === 'place' ? <Where {...props} /> : <What {...props} starts={starts} />;
}

function What({ type, form, change, starts }) {
  const { send } = useData(),
    [missing, setMissing] = useState({}),
    [bookable, setBookable] = useState(null);
  const colours = hasColours(type.name),
    later = form.when === 'later',
    canBook = !type.discreet && !type.consumable;
  useEffect(() => {
    if (later)
      send('GET', '/bookable')
        .then((list) => setBookable(list.filter((i) => i.typeId === type.id)))
        .catch(() => setBookable([]));
  }, [later, type.id, send]);

  function next(event) {
    event.preventDefault();
    const bad = {
      model: type.models.length > 0 && !colours && !form.model && 'Choose one.',
      note: form.model === OTHER && !form.note.trim() && `Write which ${colours ? 'colour' : 'one'} you need.`,
      minutes: !later && !form.minutes && !type.consumable && 'Choose how long you need it.',
    };
    setMissing(bad);
    const first = Object.keys(bad).find((key) => bad[key]);
    if (first) return document.querySelector(`[name="${first}"]`)?.focus();
    go(`/ask/${type.id}/place`);
  }

  return (
    <Page
      id="ask"
      back="/"
      title={type.name}
      stage={<ItemStage item={type.name} />}
      lead={[
        type.discreet &&
          'This is private. We ask only people who offered to help with this. They see your name only after their yes.',
        type.consumable && 'You keep it.',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <form className="form" onSubmit={next} noValidate>
        {type.models.length > 0 && (
          <Field label={colours ? 'Which colour?' : 'Which one?'} problem={missing.model}>
            {(about) => (
              <select
                {...about}
                name="model"
                value={form.model ?? (colours ? ANY : '')}
                onChange={(e) => {
                  change({ model: e.target.value });
                  setMissing({ ...missing, model: '', note: '' });
                }}
              >
                {!colours && (
                  <option value="" disabled>
                    Choose one
                  </option>
                )}
                <option value={ANY}>{colours ? 'Any colour' : 'Any one'}</option>
                {type.models.map((m) => (
                  <option key={m}>{m}</option>
                ))}
                <option value={OTHER}>{colours ? 'Another colour' : 'Another one'}</option>
              </select>
            )}
          </Field>
        )}
        {canBook && (
          <Choices
            legend="When?"
            name="when"
            className="chips two-up"
            value={form.when}
            onChange={(when) => change({ when })}
            options={[
              ['now', 'Now'],
              ['later', 'Later'],
            ]}
          />
        )}
        {!later && !type.consumable && (
          <Choices
            legend="For how long?"
            name="minutes"
            value={form.minutes}
            problem={missing.minutes}
            options={LENGTHS}
            onChange={(minutes) => {
              change({ minutes });
              setMissing({ ...missing, minutes: '' });
            }}
          />
        )}
        {later && (
          <>
            <Field label="Which day?">
              {(about) => (
                <select {...about} value={form.day} onChange={(e) => change({ day: +e.target.value })}>
                  {Array.from({ length: 14 }, (_, i) => i)
                    .filter((i) => startsOn(i).length)
                    .map((i) => (
                      <option key={i} value={i}>
                        {day(startOfDay(i))}
                      </option>
                    ))}
                </select>
              )}
            </Field>
            <div className="two">
              <Field label="From">
                {(about) => (
                  <select {...about} value={form.from} onChange={(e) => change({ from: +e.target.value })}>
                    {starts.map((t) => (
                      <option key={t} value={t}>
                        {clock(t)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="To">
                {(about) => (
                  <select {...about} value={form.hours} onChange={(e) => change({ hours: +e.target.value })}>
                    {Array.from({ length: 24 }, (_, i) => (i + 1) / 2).map((h) => (
                      <option key={h} value={h}>
                        {clock(form.from + h * 3_600_000)}
                        {new Date(form.from + h * 3_600_000).getDate() !== new Date(form.from).getDate()
                          ? ' (next day)'
                          : ''}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            {bookable?.length === 0 && (
              <p className="empty" role="status">
                Nobody accepts requests for later for this item yet. You can still ask for it when you need it.
              </p>
            )}
          </>
        )}
        <NoteField
          name="note"
          value={form.note}
          placeholder={hintFor(type)}
          soft={form.model === OTHER ? '' : 'optional'}
          hint="People see this in the alert."
          problem={missing.note}
          onChange={(e) => {
            change({ note: e.target.value });
            setMissing({ ...missing, note: '' });
          }}
        />
        <button className="go" disabled={later && bookable?.length === 0}>
          Next
        </button>
      </form>
    </Page>
  );
}
const clock = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

function Where({ type, form, change }) {
  const { home, act } = useData(),
    { run, busy, problem, setProblem } = useAction();
  const setPlace = (place) => change({ place }),
    { map, choose } = usePlaceMap(form.place, setPlace),
    later = form.when === 'later',
    chosen = [null, ANY, OTHER].includes(form.model) ? undefined : form.model;
  const ask = () =>
    run(async () => {
      if (!placeText(form.place)) throw new Error('Write which place.');
      const common = {
        typeId: type.id,
        note: form.note,
        place: placeText(form.place),
        areaId: form.areaId,
        model: chosen,
      };
      if (later) {
        const { bookingId } = await act('POST', '/bookings', {
          ...common,
          from: new Date(form.from),
          to: new Date(form.to),
        });
        return go(`/booking/${bookingId}`, { replace: true });
      }
      // An item that people keep has no time.
      await act('POST', '/asks', { ...common, minutes: form.minutes ?? undefined });
      go('/request', { replace: true });
    });
  const mine = home.me.areaId,
    areas = [...home.areas].sort((a, b) => (b.id === mine) - (a.id === mine)); // where I live comes first
  const free = problem?.details?.nextFree && Math.ceil(new Date(problem.details.nextFree) / HALF_HOUR) * HALF_HOUR;
  const take = () =>
    change({ day: Math.round((new Date(free).setHours(0, 0, 0, 0) - startOfDay(0)) / 86_400_000), from: free });

  return (
    <Page
      id="place"
      back={`/ask/${type.id}`}
      title="Where do you want to meet?"
      lead="Each alert starts with this place, so people who are near can help."
      stage={map}
    >
      <PlaceFields place={form.place} onChange={setPlace} choose={choose} />
      {areas.length > 0 && (
        <AreaField
          label="Who should we ask?"
          none="The full campus"
          words={(name) => `Only people who live in ${name}`}
          hint={form.areaId && `Fewer people see it.${later ? '' : ' You can ask the full campus later.'}`}
          areas={areas}
          value={form.areaId}
          onChange={(areaId) => {
            change({ areaId });
            setProblem(null);
          }}
        />
      )}
      <div className="end">
        {later && (
          <p className="empty">
            {fullName({ item: type.name, model: chosen })}, {lower(span(form.from, form.to))}.
          </p>
        )}
        <Problem error={problem} />
        {free && (
          <Go plain onClick={() => take()}>
            Use {time(free)} instead
          </Go>
        )}
        <Go onClick={ask} disabled={busy}>
          {busy ? 'Asking…' : later ? 'Ask for this time' : 'Ask now'}
        </Go>
      </div>
    </Page>
  );
}
