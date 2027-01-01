// Everything I borrow and lend: now, later, and before.
import { fullName } from '../catalog.js';
import { useData } from '../data.jsx';
import { askWords, day, lower, span, timeIn } from '../format.js';
import { Page, Row, Sticker } from '../ui.jsx';

function words(b, lent) {
  if (b.status === 'disputed') return 'An admin looks at the problem';
  if (b.saysReturned) return lent ? `${b.person} says that it is back` : `Waiting for ${b.person} to confirm`;
  if (b.status === 'late') return lent ? `Late. ${b.person} has it` : 'Late. Please give it back';
  if (b.status === 'out') return `${lent ? 'With' : 'From'} ${b.person}, until ${timeIn(b.ends)}`;
  if (b.looking && b.started) return lent ? 'Is it back from the last person?' : 'It is not back yet';
  if (b.looking) return 'We are looking for another one';
  if (b.handoverAsked) return b.myHandover === null ? 'Did you meet? Please answer' : `Waiting for ${b.person}`;
  if (!b.confirmed) return `${span(b.starts, b.ends)}. ${lent ? 'Needs your answer' : 'Waiting for the owner'}`;
  return b.started
    ? `${lent ? `${b.person} comes` : `Meet ${b.person}`} by ${timeIn(b.collectBy)}`
    : span(b.starts, b.ends);
}

function howItEnded(b) {
  if (b.status === 'lost') return 'Lost';
  return b.keep ? `Given, ${lower(day(b.starts))}` : `Returned, ${lower(day(b.ends))}`;
}

export function Activity() {
  const { home } = useData();
  const all = [...home.borrowing.map((b) => [b, false]), ...home.lending.map((b) => [b, true])];
  const now = all.filter(([b]) => b.started || b.status !== 'held'),
    later = all.filter(([b]) => !now.some(([n]) => n === b));
  const list = (rows) =>
    rows.map(([b, lent]) => (
      <Row
        key={b.id}
        to={`/booking/${b.id}`}
        picture={<Sticker item={b.item} />}
        title={lent ? `Your ${lower(b.item)}` : fullName(b)}
        note={words(b, lent)}
      />
    ));
  const asking = home.ask?.status === 'open';
  return (
    <Page
      id="trips"
      tab="/activity"
      title="Activity"
      lead={all.length || home.past.length || asking ? '' : 'Things that you borrow or lend appear here.'}
    >
      {(now.length > 0 || asking) && (
        <section>
          <h2>Now</h2>
          {asking && (
            <Row
              to="/request"
              picture={<Sticker item={home.ask.item} />}
              title={fullName(home.ask)}
              note={askWords(home.ask)}
            />
          )}
          {list(now)}
        </section>
      )}
      {later.length > 0 && (
        <section>
          <h2>Coming up</h2>
          {list(later)}
        </section>
      )}
      {home.past.length > 0 && (
        <section>
          <h2>Before</h2>
          {home.past.map((b) => (
            <Row
              key={b.id}
              to={`/booking/${b.id}`}
              picture={<Sticker item={b.item} />}
              title={b.lent ? `Your ${lower(b.item)}` : b.item}
              note={`${b.lent ? 'To' : 'From'} ${b.person}. ${howItEnded(b)}`}
            />
          ))}
        </section>
      )}
    </Page>
  );
}
