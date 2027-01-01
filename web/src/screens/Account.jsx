// My settings, and reporting something that went wrong.
import { useEffect, useState } from 'react';
import { call } from '../api.js';
import { useAction, useData } from '../data.jsx';
import { day, lower } from '../format.js';
import { alertState, turnOff, turnOn } from '../push.js';
import { go } from '../router.js';
import {
  AreaField,
  Choices,
  Field,
  GenderChoice,
  Go,
  Page,
  Pin,
  Problem,
  Row,
  SPOTS_WHY,
  SpotChoices,
  Switch,
} from '../ui.jsx';

const ALERT_WORDS = {
  on: 'We tell you when someone needs your item',
  off: 'Turn this on to get a yes quickly',
  install: 'On an iPhone: tap Share, then “Add to Home Screen”, and open Anyone? from there',
  blocked: 'Your browser blocks alerts from this site. Allow them in its settings',
  no: 'This browser cannot show alerts',
};

export function Account() {
  const {
      home: { me, areas },
      act,
      send,
      token,
      onSignedOut,
    } = useData(),
    { run, busy, problem } = useAction();
  const [alerts, setAlerts] = useState('off'),
    [news, setNews] = useState('');
  useEffect(() => {
    alertState().then(setAlerts);
  }, []);
  const change = (body) => run(() => act('PATCH', '/me', body));
  const setAlertsOn = (on) =>
    run(async () => {
      setNews('');
      if (on) setAlerts(await turnOn(send));
      else {
        await turnOff(send);
        setAlerts('off');
      }
    });
  const test = () =>
    run(async () => {
      const { phones } = await send('POST', '/push/test');
      setNews(phones ? 'We sent it. It arrives in a few seconds.' : 'It did not arrive. Turn alerts off and on again.');
    });
  const signOut = async () => {
    await turnOff(send).catch(() => {}); // the next person on this phone must not get my alerts
    call('POST', '/logout', { token }).catch(() => {});
    onSignedOut();
  };
  const tomorrow = new Date(Date.now() + 86_400_000 - new Date().getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);

  return (
    <Page id="me" tab="/account" title={me.name}>
      <Problem error={problem} />
      {me.blocked && (
        <p className="bad" role="alert">
          Your account is blocked. Please talk to an admin.
        </p>
      )}
      <div>
        <Row
          to="/account/spots"
          picture={<Pin name="map-pin" />}
          title="Where you spend your time"
          note={me.spots.join(', ') || 'Choose, so we can ask you when you are near'}
        />
        {['on', 'off'].includes(alerts) ? (
          <Switch label="Alerts on this phone" note={ALERT_WORDS[alerts]} on={alerts === 'on'} onChange={setAlertsOn} />
        ) : (
          <Row title="Alerts on this phone" note={ALERT_WORDS[alerts]} />
        )}
        {alerts === 'on' && (
          <Row onClick={test} picture={<Pin name="bell" />} title="Send me a test alert" note={news} />
        )}
        <Switch
          label="Quiet"
          note="No alerts for items that people need now"
          on={me.quiet}
          onChange={(quiet) => change({ quiet })}
        />
        {me.gender === 'female' && (
          <Switch
            label="Private requests"
            note="Ask me for private items, such as sanitary pads"
            on={me.discreetHelper}
            onChange={(discreetHelper) => change({ discreetHelper })}
          />
        )}
        <Row title={`Gender: ${me.gender}`} note="Is this wrong? Only an admin can change it" />
        <Switch
          label="I’m away"
          note={
            me.awayUntil
              ? `Until ${lower(day(me.awayUntil))}. Nobody can ask for your items`
              : 'Hide my items until I come back'
          }
          on={Boolean(me.awayUntil)}
          onChange={(on) => change({ awayUntil: on ? new Date(`${tomorrow}T08:00`) : null })}
        />
      </div>
      {areas.length > 0 && (
        <AreaField
          label="Where do you live?"
          hint="Some people ask only in their own hostel."
          none="Not in a hostel"
          areas={areas}
          value={me.areaId}
          onChange={(areaId) => change({ areaId })}
        />
      )}
      {me.awayUntil && (
        <Field
          label="I come back on"
          type="date"
          min={tomorrow}
          value={new Date(new Date(me.awayUntil) - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)}
          onChange={(e) => e.target.value && change({ awayUntil: new Date(`${e.target.value}T08:00`) })}
        />
      )}
      {me.role === 'admin' && (
        <Row to="/admin" picture={<Pin name="user" />} title="Admin" note="Reports, loans, new items, and hostels" />
      )}
      <div className="end">
        <Go plain disabled={busy} onClick={signOut}>
          Sign out
        </Go>
      </div>
    </Page>
  );
}

// One question, one time, for accounts that are older than this question.
export function AskGender() {
  const { act, loadTypes } = useData(),
    { run, busy, problem } = useAction(),
    [gender, setGender] = useState(null),
    [missing, setMissing] = useState('');
  const save = () =>
    gender
      ? run(async () => {
          await act('PATCH', '/me', { gender });
          loadTypes();
        })
      : setMissing('Choose one.');
  return (
    <Page id="gender" bare title="One more thing about you" lead="We ask this one time.">
      <GenderChoice
        value={gender}
        problem={missing}
        onChange={(g) => {
          setGender(g);
          setMissing('');
        }}
      />
      <div className="end">
        <Problem error={problem} />
        <Go disabled={busy} onClick={save}>
          {busy ? 'Saving…' : 'Continue'}
        </Go>
      </div>
    </Page>
  );
}

export function Spots() {
  const { home, act } = useData(),
    { run, busy, problem } = useAction(),
    [spots, setSpots] = useState(home.me.spots);
  const save = () =>
    run(async () => {
      await act('PATCH', '/me', { spots });
      go('/account', { replace: true });
    });
  return (
    <Page id="spots" back="/account" title="Where do you spend most of your time?" lead={SPOTS_WHY}>
      <SpotChoices value={spots} onChange={setSpots} />
      <div className="end">
        <Problem error={problem} />
        <Go disabled={busy} onClick={save}>
          Save
        </Go>
      </div>
    </Page>
  );
}

// ---------- When something goes wrong ----------

const WHY = ['It does not work', 'It is damaged', 'It is lost', 'I don’t have it back', 'Something else'].map((w) => [
  w,
  w,
]);
const RUDE = ['The words are rude or unsafe', 'It is spam or a joke', 'They did not come', 'Something else'].map(
  (w) => [w, w],
);

// "path" is where the report goes, and "field" is the name that the server gives to the text.
export function Report({ title, lead, options, path, body = {}, field, back }) {
  const { act } = useData(),
    { run, busy, problem } = useAction(),
    [why, setWhy] = useState(null),
    [more, setMore] = useState(''),
    [missing, setMissing] = useState(''),
    [sent, setSent] = useState(false);
  const send = (event) => {
    event.preventDefault();
    if (!why) return setMissing('Choose one.');
    run(async () => {
      await act('POST', path, { ...body, [field]: [why, more.trim()].filter(Boolean).join(': ') });
      setSent(true);
    });
  };
  if (sent)
    return (
      <Page
        id="sent"
        back={back}
        title="We sent it to the admin"
        lead="An admin reads every report. We do not match you two again."
      >
        <div className="end">
          <Go onClick={() => go(back)}>OK</Go>
        </div>
      </Page>
    );
  return (
    <Page id="problem" back={back} title={title} lead={lead}>
      <form className="form" onSubmit={send}>
        <Choices
          legend="What happened?"
          hidden
          name="why"
          look="opt"
          options={options}
          value={why}
          onChange={(w) => {
            setWhy(w);
            setMissing('');
          }}
          problem={missing}
        />
        <Field
          label="Tell us more"
          soft="optional"
          maxLength={200}
          value={more}
          onChange={(e) => setMore(e.target.value)}
        />
        <Problem error={problem} />
        <button className="go" disabled={busy}>
          Send to the admin
        </button>
      </form>
    </Page>
  );
}
export const ItemProblem = ({ id }) => (
  <Report
    title="What is the problem?"
    lead="The loan stops until an admin settles it."
    options={WHY}
    path={`/bookings/${id}/problem`}
    field="note"
    back={`/booking/${id}`}
  />
);
export const PersonReport = ({ id, name }) => (
  <Report
    title={`Report ${name}`}
    lead={`${name} does not see this.`}
    options={RUDE}
    path="/reports"
    body={{ personId: id }}
    field="reason"
    back="/activity"
  />
);
export const RequestReport = ({ id }) => (
  <Report
    title="Report this request"
    lead="The person does not see this."
    options={RUDE}
    path={`/asks/${id}/report`}
    field="reason"
    back="/alerts"
  />
);
