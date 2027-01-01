// The parts that the screens are made of.
import { useEffect, useId, useRef, useState } from 'react';
import { idle } from './art/bag.js';
import { campus, jumpTo, stand } from './art/campus.js';
import { Drawing, Icon, Scene } from './art/Scene.jsx';
import {
  ELSEWHERE,
  firstPlace,
  GENDER_WHY,
  GENDERS,
  GROUPS,
  MAX_SPOTS,
  pictureOf,
  placeId,
  PLACES,
} from './catalog.js';
import { countOf, useData, waitingForMe } from './data.jsx';
import { go } from './router.js';

const TABS = [
  ['/', 'hand', 'Borrow'],
  ['/activity', 'clock', 'Activity'],
  ['/items', 'package', 'My items'],
  ['/account', 'user', 'Account'],
];

function Link({ to, children, ...rest }) {
  return (
    <button type="button" onClick={() => go(to)} {...rest}>
      {children}
    </button>
  );
}

// One screen: a picture (optional), a heading, and the content. "tab" shows the menu, and "back" shows the arrow.
export function Page({ id, title, lead, above, intro, stage, tab, back, bare = false, children }) {
  const heading = useRef(null),
    data = useData();
  useEffect(() => {
    // a new screen starts at the top, and a screen reader reads its heading
    if (!bare) {
      scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.title = title === 'Anyone?' ? title : `${title} | Anyone?`;
  }, [title]);
  const alerts = data?.home ? countOf(waitingForMe(data.home)) : 0;
  const tabs = (icons) =>
    TABS.map(([to, icon, name]) => (
      <Link key={to} to={to} aria-current={tab === to ? 'page' : undefined}>
        {icons && <Icon name={icon} />}
        {name}
      </Link>
    ));

  return (
    <div className="app">
      <header className="bar">
        {back && (
          <Link to={back} className="round" aria-label="Back">
            <Icon name="arrow-left" />
          </Link>
        )}
        <Link to="/" className={`brand ${back ? 'wide' : ''}`}>
          Anyone?
        </Link>
        {!bare && (
          <>
            <nav className="links" aria-label="Main">
              {tabs(false)}
            </nav>
            <Link to="/alerts" className="round" aria-label={alerts ? `Alerts, ${alerts} waiting` : 'Alerts'}>
              <Icon name="bell" />
              {alerts > 0 && <i className="count">{alerts}</i>}
            </Link>
          </>
        )}
      </header>
      {data?.problem && (
        <p className="offline" role="alert">
          {data.problem}
        </p>
      )}
      <main className={`view v-${id} ${stage ? '' : 'single'}`}>
        {stage}
        <div className="panel">
          <div className="start">
            {above}
            <div>
              <h1 ref={heading} tabIndex={-1}>
                {title}
              </h1>
              {lead && <p className="lead">{lead}</p>}
            </div>
            {intro}
          </div>
          {children}
        </div>
      </main>
      {tab && (
        <nav className="tabs" aria-label="Main">
          {tabs(true)}
        </nav>
      )}
    </div>
  );
}

export const Pin = ({ name }) => (
  <i className="pic i">
    <Icon name={name} />
  </i>
); // an icon at the start of a row
export const Go = ({ plain, children, ...rest }) => (
  <button type="button" className={plain ? 'plain' : 'go'} {...rest}>
    {children}
  </button>
);
export const TextButton = (props) => <button type="button" className="text" {...props} />;
export const Problem = ({ error, id }) => (
  <p className="bad" role="alert" id={id}>
    {error?.message ?? error ?? ''}
  </p>
);
export const Quote = ({ children }) => (children ? <p className="quote">“{children}”</p> : null);

function useColor(item) {
  const type = useData()?.types?.find((t) => t.name === item);
  return GROUPS[type?.group]?.color ?? '#DCE5EC';
}
export const Sticker = ({ item, color }) => {
  const own = useColor(item);
  return (
    <i className="pic" style={{ background: color ?? own }}>
      <Drawing name={pictureOf(item)} />
    </i>
  );
};
export const ItemStage = ({ item, className = 'small' }) => {
  const color = useColor(item);
  return (
    <div className={`stage ${className}`}>
      <div className="hero-item" style={{ backgroundColor: color }}>
        <Drawing name={pictureOf(item)} />
      </div>
    </div>
  );
};

// A line in a list. With "to" or "onClick" it is a button, and otherwise only text.
export function Row({ picture, title, note, to, onClick, end }) {
  const Tag = to || onClick ? 'button' : 'div';
  return (
    <Tag className="row" {...(Tag === 'button' && { type: 'button', onClick: onClick ?? (() => go(to)) })}>
      {picture}
      <span>
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      {end ?? (Tag === 'button' && <Icon name="chevron-right" />)}
    </Tag>
  );
}

export const Facts = ({ rows }) => (
  <dl className="facts">
    {rows
      .filter(([, value]) => value)
      .map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
  </dl>
);

// A labelled text box. The hint and the problem are linked to it, so a screen reader reads them too.
export function Field({ label, soft, hint, problem, inputRef, children, ...input }) {
  const id = useId();
  const about = {
    id,
    'aria-invalid': problem ? true : undefined,
    'aria-describedby': [hint && `${id}-hint`, problem && `${id}-problem`].filter(Boolean).join(' ') || undefined,
  };
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {soft && <span className="soft"> ({soft})</span>}
      </label>
      {children ? children(about) : <input ref={inputRef} {...about} {...input} />}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      {problem && (
        <p className="bad" id={`${id}-problem`} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

// A few words from the person. The server has the same limit.
export const NOTE_MAX = 80;
export const NoteField = (props) => (
  <Field label="Description" soft="optional" maxLength={NOTE_MAX} autoComplete="off" {...props} />
);

// One choice from a list: [[value, name, small text]].
export function Choices({
  legend,
  hint,
  hidden,
  name,
  options,
  value,
  onChange,
  problem,
  look = 'chip',
  className = 'chips',
}) {
  return (
    <fieldset className={look === 'opt' ? 'opts' : undefined}>
      <legend>{hidden ? <span className="sr">{legend}</span> : <h2>{legend}</h2>}</legend>
      <div className={look === 'opt' ? undefined : className}>
        {options.map(([key, text, small]) => (
          <label key={key} className={look}>
            <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} />
            <span>
              {text}
              {small && <small>{small}</small>}
            </span>
          </label>
        ))}
      </div>
      {hint && <p className="empty after">{hint}</p>}
      <Problem error={problem} />
    </fieldset>
  );
}
export const GenderChoice = (props) => (
  <Choices legend="Gender" name="gender" className="chips two-up" options={GENDERS} hint={GENDER_WHY} {...props} />
);

// Where someone spends most of their time. It is only a hint for who to ask first, and nobody else sees it.
export const SPOTS_WHY = `Choose up to ${MAX_SPOTS}. If someone needs your item there, we ask you first. Nobody else sees this.`;
export function SpotChoices({ legend, value, onChange, problem }) {
  const change = (name) => onChange(value.includes(name) ? value.filter((v) => v !== name) : [...value, name]);
  return (
    <fieldset>
      <legend>{legend ? <h2>{legend}</h2> : <span className="sr">Places</span>}</legend>
      <div className="chips places">
        {Object.values(PLACES).map(({ name }) => (
          <label key={name} className="chip">
            <input
              type="checkbox"
              name="spots"
              checked={value.includes(name)}
              disabled={!value.includes(name) && value.length >= MAX_SPOTS}
              onChange={() => change(name)}
            />
            <span>{name}</span>
          </label>
        ))}
      </div>
      <Problem error={problem} />
    </fieldset>
  );
}

export function Switch({ label, note, on, onChange, picture, onOpen }) {
  const words = (
    <>
      <b>{label}</b>
      {note && <small>{note}</small>}
    </>
  );
  return (
    <div className="row">
      {picture}
      {onOpen ? (
        <button type="button" className="words" onClick={onOpen}>
          {words}
        </button>
      ) : (
        <span>{words}</span>
      )}
      <button
        type="button"
        className="switch"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
      />
    </div>
  );
}

// The map, the places, and the exact spot. "place" is { id, spot }.
export function usePlaceMap(place, onChange) {
  const bag = useRef(null),
    choose = useRef(null),
    shown = useRef(place.id);
  choose.current = (id) => onChange(firstPlace(id));
  useEffect(() => {
    if (shown.current !== place.id) jumpTo(bag.current, place.id);
    shown.current = place.id;
    document
      .querySelectorAll('.map [data-place]')
      .forEach((g) => g.classList.toggle('on', g.dataset.place === place.id));
  }, [place.id]);
  const map = (
    <Scene
      scene="map"
      className="stage green"
      html={campus(place.id)}
      play={(el) => {
        bag.current = stand(el, place.id);
        idle(bag.current);
        el.onclick = (event) => {
          const g = event.target.closest('[data-place]');
          if (g) choose.current(g.dataset.place);
        };
      }}
    />
  );
  return { map, choose: (id) => choose.current(id) };
}
export function PlaceFields({ place, onChange, choose }) {
  const { me, areas } = useData().home,
    here = me.spots.map(placeId),
    hostels = useId();
  return (
    <>
      <Choices
        legend="Place"
        hidden
        name="place"
        className="chips places"
        value={place.id}
        onChange={choose}
        options={Object.entries(PLACES)
          .map(([id, { name }]) => [id, name, here.includes(id) && 'You are often here'])
          .concat([[ELSEWHERE, 'Somewhere else']])}
      />
      <Field
        label={place.id === ELSEWHERE ? 'Which place?' : 'Exact spot'}
        list={place.id === ELSEWHERE ? hostels : undefined}
        value={place.spot}
        maxLength={40}
        autoComplete="off"
        onChange={(e) => onChange({ ...place, spot: e.target.value })}
      />
      <datalist id={hostels}>
        {areas.map((a) => (
          <option key={a.id} value={a.name} />
        ))}
      </datalist>
    </>
  );
}

// A list of places where people live. "none" is the first line, for example "The full campus".
export const AreaField = ({ label, hint, none, areas, value, onChange, words = (name) => name }) => (
  <Field label={label} hint={hint}>
    {(about) => (
      <select {...about} value={value ?? ''} onChange={(e) => onChange(e.target.value ? +e.target.value : null)}>
        <option value="">{none}</option>
        {areas.map((a) => (
          <option key={a.id} value={a.id}>
            {words(a.name)}
          </option>
        ))}
      </select>
    )}
  </Field>
);

// For things that can't be undone: a pop-up asks first. "ask" is the question, and "sure" is the yes.
export function SureButton({ children, ask, why, sure, no = 'No, go back', onSure, ...rest }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="plain" {...rest} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && <Sure {...{ ask, why, sure, no, onSure }} onClose={() => setOpen(false)} />}
    </>
  );
}
function Sure({ ask, why, sure, no, onSure, onClose }) {
  const box = useRef(null),
    id = useId(),
    close = () => {
      box.current.close();
      onClose();
    }; // the browser goes back to the button
  useEffect(() => {
    if (!box.current.open) box.current.showModal();
  }, []);
  return (
    <dialog
      ref={box}
      className="sure"
      aria-labelledby={id}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === box.current) close();
      }}
    >
      <div>
        <h2 id={id} tabIndex={-1} autoFocus>
          {ask}
        </h2>
        {why && <p>{why}</p>}
        <Go
          onClick={() => {
            close();
            onSure();
          }}
        >
          {sure}
        </Go>
        <Go plain onClick={close}>
          {no}
        </Go>
      </div>
    </dialog>
  );
}
