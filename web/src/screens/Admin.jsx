// For admins: reports, people who are stopped, and every open loan with its full story.
import { useCallback, useEffect, useState } from 'react';
import { useAction, useData } from '../data.jsx';
import { lower, span, time } from '../format.js';
import { Field, Go, Page, Problem, Row, SureButton } from '../ui.jsx';

const STATUS = { disputed: 'Problem', late: 'Late', out: 'With the borrower', held: 'Waiting for pickup' };
const EVENT = { asked: 'Asked', accepted: 'Said yes', booked: 'Booked', confirmed: 'Owner said yes', out: 'Handed over', due_soon: 'Reminder sent', late: 'Became late', says_returned: 'Borrower says it is back',
  disputed: 'Problem reported', at_risk: 'At risk, the item is late', refused: 'Owner can’t', moved: 'Moved to another item', starts_soon: 'Reminder sent', check: 'Asked the owner again', unsure: 'Owner did not answer' };

export function Admin() {
  const { home, send } = useData(), { run, busy, problem } = useAction(), [data, setData] = useState(null);
  const load = useCallback(async () => setData(await send('GET', '/admin')), [send]);
  useEffect(() => { run(load); }, [run, load, home]); // new data arrives with every live update
  const does = (path, body) => run(async () => { await send('POST', `/admin${path}`, body ?? {}); await load(); });
  return (
    <Page id="admin" tab="/account" back="/account" title="Admin">
      <Problem error={problem} />
      {data && <>
        <section className="stack"><h2>Reports</h2>
          {!data.reports.length && <p className="empty">No open reports.</p>}
          {data.reports.map((r) => (
            <article className="card" key={r.id}><p><b>{r.reported}</b>, reported by {r.reporter}</p><p className="quote">{r.reason}</p>
              <div className="two"><Go plain disabled={busy} onClick={() => does(`/reports/${r.id}/dismiss`)}>Close report</Go>
                <SureButton disabled={busy} sure={`Yes, block ${r.reported}`} onSure={() => does(`/people/${r.reported_id}/block`)}>Block {r.reported}</SureButton></div></article>))}
        </section>
        {data.stopped.length > 0 && <section><h2>Cannot borrow now</h2>
          {data.stopped.map((p) => <Row key={p.id} title={p.name} note={[p.blocked && 'Blocked', p.lost && `Lost: ${p.lost}`].filter(Boolean).join('. ')}
            end={<button type="button" className="text" disabled={busy} onClick={() => does(`/people/${p.id}/allow`)}>Allow again</button>} />)}</section>}
        <section className="stack"><h2>Open loans</h2>
          {!data.bookings.length && <p className="empty">Nothing is on loan.</p>}
          {data.bookings.map((b) => <Loan key={b.id} b={b} busy={busy} does={does} />)}
        </section>
      </>}
    </Page>
  );
}

function Loan({ b, does, busy }) {
  const [note, setNote] = useState(''), ready = note.trim() && !busy;
  return (
    <details className="card">
      <summary><b>{b.item}</b><span className={`badge ${['disputed', 'late'].includes(b.status) ? 'yes' : ''}`}>{STATUS[b.status]}</span><small>From {b.owner} to {b.borrower}. {span(b.starts, b.ends)}</small></summary>
      <ol className="story">{(b.history ?? []).map((e, i) => <li key={i}><b>{EVENT[e.what] ?? e.what}</b>{e.note && `: ${lower(e.note)}`}<small>{time(e.at)}</small></li>)}</ol>
      <Field label="Your reason" hint="We keep it with the loan." maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="two">
        {b.status === 'held' ? <Go plain disabled={!ready} onClick={() => does(`/bookings/${b.id}/release`, { note })}>Free the item</Go> : <>
          <Go plain disabled={!ready} onClick={() => does(`/bookings/${b.id}/settle`, { outcome: 'returned', note })}>It came back</Go>
          <Go plain disabled={!ready} onClick={() => does(`/bookings/${b.id}/settle`, { outcome: 'lost', note })}>It is lost</Go></>}
      </div>
    </details>
  );
}
