// Chooses the screen for the address in the address bar.
import { useCallback, useEffect, useState } from 'react';
import { GROUPS } from './catalog.js';
import { DataProvider, useData } from './data.jsx';
import { go, usePath } from './router.js';
import { Account, AskGender, ItemProblem, PersonReport, RequestReport, Spots } from './screens/Account.jsx';
import { Activity } from './screens/Activity.jsx';
import { Admin } from './screens/Admin.jsx';
import { Booking } from './screens/Booking.jsx';
import { AskFlow, Group, Home } from './screens/Borrow.jsx';
import Demo from './screens/Demo.jsx';
import { FirstItems, ItemForm, Items, Suggest } from './screens/Items.jsx';
import { Alerts, Help, OpenRequests } from './screens/Lend.jsx';
import { Found, Request } from './screens/Request.jsx';
import SignIn from './screens/SignIn.jsx';
import { celebrated, savedToken } from './storage.js';
import { Go, Page } from './ui.jsx';

export default function App() {
  const [token, setToken] = useState(savedToken.read),
    path = usePath();
  const changeToken = useCallback((next) => {
    savedToken.save(next);
    setToken(next);
  }, []);
  const signOut = useCallback(() => {
    changeToken(null);
    go('/', { replace: true });
  }, [changeToken]);

  if (path === '/demo') return <Demo />;
  if (!token) return <SignIn onSignedIn={changeToken} />;
  return (
    <DataProvider key={token} token={token} onSignedOut={signOut}>
      <Screens path={path} />
    </DataProvider>
  );
}

// An alert opens /open/ask-12 or /open/booking-5. What that shows depends on who I am, and on what happened since.
function placeOf(tag, { ask, plans }) {
  const [kind, id] = tag.split('-');
  if (kind === 'ask') return ask?.id === +id ? '/request' : `/help/${id}`;
  if (kind === 'booking') return plans.some((p) => p.bookingId === +id) ? '/alerts' : `/booking/${id}`;
  return '/';
}

function Screens({ path }) {
  const { home, problem, refresh } = useData(),
    [, page = '', a = '', b = ''] = path.split('/'),
    [seen, setSeen] = useState(celebrated.read);
  const target = page === 'open' && home ? placeOf(a, home) : null;
  useEffect(() => {
    if (target) go(target, { replace: true });
  }, [target]);

  if (!home)
    return problem ? (
      <Page id="offline" bare title="We can’t open Anyone?" lead={problem}>
        <div className="end">
          <Go onClick={refresh}>Try again</Go>
        </div>
      </Page>
    ) : (
      <main className="app loading">
        <p role="status">Opening Anyone?…</p>
      </main>
    );

  // Accounts from before we asked for it.
  if (!home.me.gender) return <AskGender />;

  // Someone just said yes to my request.
  const yes =
    home.ask?.status === 'matched' &&
    home.borrowing.find((loan) => loan.askId === home.ask.id && loan.status === 'held');
  if (yes && seen !== String(yes.id) && ['', 'request'].includes(page))
    return (
      <Found
        booking={yes}
        onDone={() => {
          celebrated.save(String(yes.id));
          setSeen(String(yes.id));
          go(`/booking/${yes.id}`, { replace: true });
        }}
      />
    );

  switch (page) {
    case '':
      return <Home />;
    case 'group':
      if (GROUPS[a]) return <Group id={a} />;
      break;
    case 'ask':
      return <AskFlow key={a} typeId={+a} step={b} />;
    case 'request':
      return <Request />;
    case 'booking':
      return <Booking key={a} id={+a} step={b} />;
    case 'alerts':
      return <Alerts />;
    case 'needs':
      return <OpenRequests />;
    case 'help':
      return <Help key={a} id={+a} start={b} />;
    case 'activity':
      return <Activity />;
    case 'items':
      return a === 'suggest' ? (
        <Suggest lend />
      ) : a ? (
        <ItemForm key={a + b} id={a === 'new' ? null : +a} typeId={+b} />
      ) : (
        <Items />
      );
    case 'welcome':
      return <FirstItems />;
    case 'suggest':
      return <Suggest />;
    case 'account':
      return a === 'spots' ? <Spots /> : <Account />;
    case 'problem':
      return <ItemProblem id={+a} />;
    case 'report':
      return <PersonReport id={+a} name={decodeURIComponent(b)} />;
    case 'report-request':
      return <RequestReport id={+a} />;
    case 'admin':
      return <Admin />;
    case 'open':
      return null;
    default:
  }
  return (
    <Page id="missing" title="This page does not exist" back="/">
      <div className="end">
        <Go onClick={() => go('/')}>Open the first page</Go>
      </div>
    </Page>
  );
}
