// The demo: several phones next to each other, in a private practice campus with made-up students.
// Each phone is this same website in a frame, signed in as another student.
import { useState } from 'react';
import { call } from '../api.js';
import { useAction } from '../data.jsx';
import { go } from '../router.js';
import { demo } from '../storage.js';
import { Go, Problem } from '../ui.jsx';

const ADMIN = 9;

export default function Demo() {
  const [data, setData] = useState(demo.read), [shown, setShown] = useState(0), [news, setNews] = useState(''), { run, busy, problem } = useAction();
  const start = () => run(async () => { const made = await call('POST', '/demo'); demo.save(made); setNews(''); setShown(0); setData(made); });
  const tokens = data?.phones.map((p) => p.token);

  // Three real requests at the same moment. The database lets only one of them win.
  const race = () => run(async () => {
    const { ask } = await call('GET', '/home', { token: tokens[0] });
    if (ask?.status !== 'open') throw new Error(`First ask for an iron on ${data.phones[0].name}’s phone.`);
    const answers = await Promise.all(tokens.slice(1).map((token) => call('POST', `/asks/${ask.id}/accept`, { token }).catch(() => null)));
    const won = answers.findIndex((a) => a?.accepted), others = answers.filter((a) => a && !a.accepted).length;
    setNews(won < 0 ? 'Nobody was asked in time. Try it again.' : `${data.phones[won + 1].name} was first. The other ${others} got “Sorted, thanks anyway!”. One iron, one yes.`);
  });
  const late = () => run(async () => {
    await call('POST', '/demo/bookings', { token: tokens[0] });
    await call('POST', '/demo/late', { token: tokens[0] });
    setNews(`An HDMI cable did not come back in time, and ${data.phones[0].name} has it next. In a few seconds, the app finds a plan. Open Alerts on all four phones and say yes.`);
  });

  if (!data) return (
    <main className="demo intro">
      <h1>Try Anyone? with four phones</h1>
      <p className="lead">You get your own practice campus with made-up students. You control the phone of the person who asks and the phones of three people who can help. Time runs 12 times faster, so 2 minutes become 10 seconds.</p>
      <Problem error={problem} />
      <Go onClick={start} disabled={busy}>{busy ? 'Making your campus…' : 'Start the demo'}</Go>
      <button type="button" className="text" onClick={() => go('/')}>Back to sign in</button>
    </main>
  );
  const all = [...data.phones.map((p, i) => [i, p.name, p.role === 'borrower' ? 'needs something' : 'can help']), [ADMIN, data.admin.name, 'is the admin']];
  return (
    <main className="demo">
      <header>
        <div><h1>Anyone? demo</h1>
          <ol className="how"><li>On {data.phones[0].name}’s phone: Room, Iron, 1 hour, Ask now.</li><li>Say yes on one of the other phones, or let all three say yes at once.</li><li>Read the code to the helper, hand the iron over, and give it back.</li></ol></div>
        <div className="stack"><Go onClick={race} disabled={busy}>All three say yes at once</Go><Go plain onClick={late} disabled={busy}>Make an item late</Go><Go plain onClick={start} disabled={busy}>Start again</Go></div>
      </header>
      <p className="demo-news" role="status">{problem ? problem.message : news}</p>
      <nav className="pick" aria-label="Phones">{all.map(([n, name]) => <button type="button" key={n} aria-pressed={shown === n} onClick={() => setShown(n)}>{name}</button>)}</nav>
      <div className="phones">
        {all.map(([n, name, role]) => (
          <figure key={`${data.blockId}-${n}`} className={shown === n ? 'shown' : ''}><figcaption><b>{name}</b> {role}</figcaption>
            <div className="glass"><iframe src={`/phone/${n}/${n === ADMIN ? 'admin' : ''}`} title={`${name}’s phone`} /></div></figure>))}
      </div>
    </main>
  );
}
