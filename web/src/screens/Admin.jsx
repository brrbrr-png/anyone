// For admins: reports, people who are stopped, and every open loan with its full story.
import { useCallback, useEffect, useState } from 'react';
import { useAction, useData } from '../data.jsx';
import { GENDERS, GROUPS } from '../catalog.js';
import { lower, span, time } from '../format.js';
import { Field, Go, Page, Problem, Row, SureButton } from '../ui.jsx';

const STATUS = { disputed: 'Problem', late: 'Late', out: 'With the borrower', held: 'Waiting for pickup' };
const EVENT = {
  asked: 'Asked',
  offer_taken: 'Took a late offer',
  message: 'wrote',
  place_asked: 'Suggested another place',
  place_agreed: 'Agreed to the new place',
  place_kept: 'Kept the old place',
  handover_asked: 'Asked both if they met',
  still_meeting: 'Needs more time to meet',
  says_gave: 'Owner says they gave it',
  says_not_got: 'Borrower says they do not have it',
  accepted: 'Said yes',
  booked: 'Booked',
  confirmed: 'Owner said yes',
  out: 'Handed over',
  due_soon: 'Reminder sent',
  late: 'Became late',
  says_returned: 'Borrower says it is back',
  disputed: 'Problem reported',
  at_risk: 'At risk, the item is late',
  refused: 'Owner can’t',
  moved: 'Moved to another item',
  starts_soon: 'Reminder sent',
  check: 'Asked the owner again',
  unsure: 'Owner did not answer',
};

export function Admin() {
  const { home, send, act, loadTypes } = useData(),
    { run, busy, problem } = useAction(),
    [data, setData] = useState(null);
  const load = useCallback(async () => setData(await send('GET', '/admin')), [send]);
  useEffect(() => {
    run(load);
  }, [run, load, home]); // new data arrives with every live update
  const does = (path, body) =>
    run(async () => {
      await send('POST', `/admin${path}`, body ?? {});
      await load();
    });
  const areas = (method, path, name, gender) => run(() => act(method, `/admin/areas${path}`, name && { name, gender }));
  return (
    <Page id="admin" tab="/account" back="/account" title="Admin">
      <Problem error={problem} />
      {data && (
        <>
          <section className="stack">
            <h2>Reports</h2>
            {!data.reports.length && <p className="empty">No open reports.</p>}
            {data.reports.map((r) => (
              <article className="card" key={r.id}>
                {r.aboutMe ? (
                  <p>
                    <b>Someone reported you</b>
                  </p>
                ) : (
                  <>
                    <p>
                      <b>{r.reported}</b>, reported by {r.reporter}
                    </p>
                    <p className="quote">{r.reason}</p>
                    {r.messages?.length > 0 && <Written messages={r.messages} />}
                  </>
                )}
                {r.mine ? (
                  <p className="empty">This is about you, so another admin must decide it.</p>
                ) : (
                  <div className="two">
                    <Go plain disabled={busy} onClick={() => does(`/reports/${r.id}/dismiss`)}>
                      Close report
                    </Go>
                    <SureButton
                      disabled={busy}
                      ask={`Block ${r.reported}?`}
                      why="They can’t borrow or lend until an admin allows them again."
                      sure={`Yes, block ${r.reported}`}
                      onSure={() => does(`/people/${r.reported_id}/block`)}
                    >
                      Block {r.reported}
                    </SureButton>
                  </div>
                )}
              </article>
            ))}
          </section>
          {data.stopped.length > 0 && (
            <section>
              <h2>Cannot borrow now</h2>
              {data.stopped.map((p) => (
                <Row
                  key={p.id}
                  title={p.name}
                  note={[p.blocked && 'Blocked', p.lost && `Lost: ${p.lost}`].filter(Boolean).join('. ')}
                  end={
                    !p.mine && (
                      <button
                        type="button"
                        className="text"
                        disabled={busy}
                        onClick={() => does(`/people/${p.id}/allow`)}
                      >
                        Allow again
                      </button>
                    )
                  }
                />
              ))}
            </section>
          )}
          {data.suggestions.length > 0 && (
            <section className="stack">
              <h2>New items</h2>
              {data.suggestions.map((s) => (
                <Suggestion
                  key={s.id}
                  s={s}
                  busy={busy}
                  answer={async (body) => {
                    await does(`/suggestions/${s.id}`, body);
                    loadTypes();
                  }}
                />
              ))}
            </section>
          )}
          <section className="stack">
            <h2>Open loans</h2>
            {!data.bookings.length && <p className="empty">Nothing is on loan.</p>}
            {data.bookings.map((b) => (
              <Loan key={b.id} b={b} busy={busy} does={does} />
            ))}
          </section>
          <section className="stack">
            <h2>Wrong gender</h2>
            <p className="empty">For a student who chose the wrong one. Ask them first. Nobody can change their own.</p>
            <CorrectGender send={send} />
          </section>
          <section className="stack">
            <h2>Hostels</h2>
            <p className="empty">People choose where they live, and can ask only in one hostel.</p>
            <Area key={data.areas.length} busy={busy} save={(name, gender) => areas('POST', '', name, gender)} />
            {data.areas.length > 0 && (
              <details>
                <summary>All {data.areas.length} hostels</summary>
                <div className="stack">
                  {data.areas.map((a) => (
                    <Area
                      key={`${a.id}-${a.name}`}
                      area={a}
                      busy={busy}
                      save={(name) => areas('PATCH', `/${a.id}`, name)}
                      remove={() => areas('DELETE', `/${a.id}`)}
                    />
                  ))}
                </div>
              </details>
            )}
          </section>
        </>
      )}
    </Page>
  );
}

// What the two people wrote. An admin sees it only after a report or a problem.
const Written = ({ messages }) => (
  <details>
    <summary>Their messages</summary>
    <ol className="story">
      {messages.map((m, i) => (
        <li key={i}>
          <b>{m.who}</b>: {m.text}
          <small>{time(m.at)}</small>
        </li>
      ))}
    </ol>
  </details>
);

function Loan({ b, does, busy }) {
  const [note, setNote] = useState(''),
    ready = note.trim() && !busy;
  return (
    <details className="card">
      <summary>
        <b>{b.item}</b>
        <span className={`badge ${['disputed', 'late'].includes(b.status) ? 'yes' : ''}`}>{STATUS[b.status]}</span>
        <small>
          From {b.owner} to {b.borrower}. {b.keep ? time(b.starts) : span(b.starts, b.ends)}
        </small>
      </summary>
      <ol className="story">
        {(b.history ?? []).map((e, i) => (
          <li key={i}>
            <b>
              {e.what === 'message' && `${e.who} `}
              {EVENT[e.what] ?? e.what}
            </b>
            {e.note && `: ${e.what === 'message' ? e.note : lower(e.note)}`}
            <small>{time(e.at)}</small>
          </li>
        ))}
      </ol>
      {b.mine ? (
        <p className="empty">This is about you, so another admin must decide it.</p>
      ) : (
        <>
          <Field
            label="Your reason"
            hint="We keep it with the loan."
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="two">
            {b.status === 'held' ? (
              <Go plain disabled={!ready} onClick={() => does(`/bookings/${b.id}/release`, { note })}>
                Free the item
              </Go>
            ) : (
              <>
                <Go
                  plain
                  disabled={!ready}
                  onClick={() => does(`/bookings/${b.id}/settle`, { outcome: 'returned', note })}
                >
                  It came back
                </Go>
                <Go plain disabled={!ready} onClick={() => does(`/bookings/${b.id}/settle`, { outcome: 'lost', note })}>
                  It is lost
                </Go>
              </>
            )}
          </div>
        </>
      )}
    </details>
  );
}

// The admin can correct the name and the group first, so the list stays tidy.
function Suggestion({ s, answer, busy }) {
  const [name, setName] = useState(s.name),
    [group, setGroup] = useState(s.group);
  return (
    <article className="card">
      <p>{s.person} asks for this item.</p>
      <Field label="Name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      <Field label="Group">
        {(about) => (
          <select {...about} value={group} onChange={(e) => setGroup(e.target.value)}>
            {Object.entries(GROUPS).map(([id, g]) => (
              <option key={id} value={id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="two">
        <Go disabled={busy || !name.trim()} onClick={() => answer({ add: true, name, group })}>
          Add it
        </Go>
        <Go plain disabled={busy} onClick={() => answer({ add: false })}>
          Don’t add it
        </Go>
      </div>
    </article>
  );
}

function CorrectGender({ send }) {
  const { run, busy, problem } = useAction(),
    [email, setEmail] = useState(''),
    [gender, setGender] = useState('female'),
    [news, setNews] = useState('');
  const save = (event) => {
    event.preventDefault();
    setNews('');
    run(async () => {
      const { name } = await send('POST', '/admin/gender', { email: email.trim(), gender });
      setNews(`Saved for ${name}.`);
      setEmail('');
    });
  };
  return (
    <form className="card" onSubmit={save}>
      <Field
        label="Their college email"
        type="email"
        required
        maxLength={100}
        autoComplete="off"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Field label="Correct gender">
        {(about) => (
          <select {...about} value={gender} onChange={(e) => setGender(e.target.value)}>
            {GENDERS.map(([key, words]) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Problem error={problem} />
      {news && (
        <p className="empty" role="status">
          {news}
        </p>
      )}
      <button className="plain" disabled={busy}>
        Save
      </button>
    </form>
  );
}

const LIVES = { '': 'Everyone', female: 'Women', male: 'Men' };
function Area({ area, save, remove, busy }) {
  const [name, setName] = useState(area?.name ?? ''),
    [gender, setGender] = useState(''),
    changed = name.trim() && name.trim() !== area?.name;
  return (
    <div className="card">
      <Field
        label={area ? LIVES[area.gender ?? ''] : 'Add a hostel'}
        maxLength={40}
        autoComplete="off"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {!area && (
        <Field label="Who can live there?">
          {(about) => (
            <select {...about} value={gender} onChange={(e) => setGender(e.target.value)}>
              {Object.entries(LIVES).map(([key, words]) => (
                <option key={key} value={key}>
                  {words}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <div className="two">
        <Go plain disabled={busy || !changed} onClick={() => save(name, gender || null)}>
          {area ? 'Save' : 'Add'}
        </Go>
        {area && (
          <SureButton disabled={busy} ask={`Remove ${area.name}?`} sure={`Yes, remove ${area.name}`} onSure={remove}>
            Remove
          </SureButton>
        )}
      </div>
    </div>
  );
}
