// The things I can lend.
import { useCallback, useEffect, useState } from 'react';
import { FIRST_ITEMS, GROUPS, hasColours, hintFor } from '../catalog.js';
import { useAction, useData } from '../data.jsx';
import { lower, timeIn } from '../format.js';
import { go } from '../router.js';
import {
  Choices,
  Field,
  Go,
  ItemStage,
  NoteField,
  Page,
  Problem,
  Row,
  Sticker,
  SureButton,
  Switch,
  TextButton,
} from '../ui.jsx';

function useItems() {
  const { send } = useData(),
    [items, setItems] = useState(null),
    [problem, setProblem] = useState(null);
  const load = useCallback(() => send('GET', '/items').then(setItems).catch(setProblem), [send]);
  useEffect(() => {
    load();
  }, [load]);
  return { items, problem };
}

export function Items() {
  const { home, send, loadTypes } = useData(),
    { items, problem } = useItems(),
    [asked, setAsked] = useState([]);
  useEffect(() => {
    loadTypes();
    send('GET', '/item-types/suggestions')
      .then(setAsked)
      .catch(() => {});
  }, [send, loadTypes]);
  const out = (item) =>
    home.lending.find((b) => b.item === item.name && b.model === item.model && ['out', 'late'].includes(b.status));
  return (
    <Page id="items" tab="/items" title="My items" lead="We ask you each time. You can always say no.">
      <Problem error={problem} />
      <div>
        {items?.map((item) => (
          <Row
            key={item.id}
            to={`/items/${item.id}`}
            picture={<Sticker item={item.name} />}
            title={item.club ? `${item.name} (${item.club})` : item.name}
            note={
              out(item)
                ? `With ${out(item).person} until ${timeIn(out(item).ends)}`
                : [item.giveaway && 'They can keep it', item.model, item.note].filter(Boolean).join('. ') ||
                  'Add a description'
            }
          />
        ))}
        {items?.length === 0 && <p className="empty">You have no items here yet. Add one, and help someone today.</p>}
      </div>
      {asked.length > 0 && (
        <section>
          <h2>New items that you asked for</h2>
          {asked.map((s) => (
            <Row
              key={s.id}
              title={s.name}
              to={s.status === 'added' ? `/items/new/${s.typeId}` : undefined}
              note={
                {
                  open: 'Waits for an admin',
                  added: 'It is in the list now. Add yours',
                  refused: 'An admin did not add it',
                }[s.status]
              }
            />
          ))}
        </section>
      )}
      <div className="end">
        <Go onClick={() => go('/items/new')}>Add an item</Go>
      </div>
    </Page>
  );
}

// The last step for a new account, and only then. Without items in the list, there is nobody to ask.
export function FirstItems() {
  const { types, loadTypes, send, act } = useData(),
    { run, busy, problem } = useAction(),
    [mine, setMine] = useState([]);
  useEffect(loadTypes, [loadTypes]);
  if (!types) return null;
  const change = (id) => setMine(mine.includes(id) ? mine.filter((m) => m !== id) : [...mine, id]);
  const save = () =>
    run(async () => {
      for (const typeId of mine) {
        await send('POST', '/items', { typeId, bookable: true });
        // If the internet stops halfway, the next try adds only the rest.
        setMine((rest) => rest.filter((id) => id !== typeId));
      }
      await act('GET', '/items');
      go('/', { replace: true });
    });
  return (
    <Page
      id="first-items"
      title="What can you lend?"
      lead="Tap what you have. We ask you each time, and you can always say no."
    >
      <fieldset>
        <legend className="sr">Things that you have</legend>
        <div className="chips places">
          {FIRST_ITEMS.map((name) => types.find((t) => t.name === name))
            .filter(Boolean)
            .map((type) => (
              <label key={type.id} className="chip">
                <input type="checkbox" name="items" checked={mine.includes(type.id)} onChange={() => change(type.id)} />
                <span>{type.name}</span>
              </label>
            ))}
        </div>
      </fieldset>
      <p className="empty">Clothes and everything else: add them at any time in My items.</p>
      <div className="end">
        <Problem error={problem} />
        <Go disabled={busy || !mine.length} onClick={save}>
          {busy ? 'Saving…' : mine.length ? `Add ${mine.length} ${mine.length === 1 ? 'item' : 'items'}` : 'Add items'}
        </Go>
        <Go plain disabled={busy} onClick={() => go('/', { replace: true })}>
          Skip for now
        </Go>
      </div>
    </Page>
  );
}

const OTHER = 'other',
  UNKNOWN = '';
export function ItemForm({ id, typeId }) {
  const { types } = useData(),
    { items, problem } = useItems(),
    item = items?.find((i) => i.id === id);
  if (problem)
    return (
      <Page id="item" back="/items" title="My items">
        <Problem error={problem} />
      </Page>
    );
  if (!types || !items) return null;
  if (id && !item) return <Page id="missing" back="/items" title="This item is not on your list" />;
  return <Form key={id} item={item} types={types} startType={typeId} />;
}

function Form({ item, types, startType }) {
  const { act } = useData(),
    { run, busy, problem } = useAction();
  const [typeId, setTypeId] = useState(item?.typeId ?? (startType || '')),
    type = types.find((t) => t.id === +typeId),
    models = type?.models ?? [],
    colours = hasColours(type?.name);
  const own = item?.model && !models.includes(item.model);
  const [model, setModel] = useState(own ? OTHER : (item?.model ?? UNKNOWN)),
    [otherModel, setOtherModel] = useState(own ? item.model : '');
  const [note, setNote] = useState(item?.note ?? ''),
    [bookable, setBookable] = useState(item?.bookable ?? true),
    [giveaway, setGiveaway] = useState(item?.giveaway ?? false);
  const canBook = type && !type.discreet && !type.consumable;

  const save = (event) => {
    event.preventDefault();
    run(async () => {
      const body = {
        model: model === OTHER || !models.length ? otherModel : model,
        note,
        bookable: Boolean(bookable && canBook && !giveaway),
        giveaway: Boolean(giveaway && !type.consumable),
      };
      await (item ? act('PATCH', `/items/${item.id}`, body) : act('POST', '/items', { typeId: +typeId, ...body }));
      go('/items', { replace: true });
    });
  };
  const remove = () =>
    run(async () => {
      await act('DELETE', `/items/${item.id}`);
      go('/items', { replace: true });
    });

  return (
    <Page
      id="item"
      back="/items"
      title={item ? item.name : 'What can you lend?'}
      stage={type && <ItemStage item={type.name} />}
    >
      <form className="form" onSubmit={save}>
        {!item && (
          <Field label="Item">
            {(about) => (
              <select
                {...about}
                required
                value={typeId}
                onChange={(e) => {
                  setTypeId(e.target.value);
                  setModel(UNKNOWN);
                  setOtherModel('');
                }}
              >
                <option value="" disabled>
                  Choose an item
                </option>
                {Object.entries(GROUPS).map(([group, { name }]) => (
                  <optgroup key={group} label={name}>
                    {types
                      .filter((t) => t.group === group)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            )}
          </Field>
        )}
        {!type && <TextButton onClick={() => go('/items/suggest')}>My item is not in the list</TextButton>}
        {models.length > 0 && (
          <Field label={colours ? 'Colour' : 'Model'}>
            {(about) => (
              <select {...about} required={colours} value={model} onChange={(e) => setModel(e.target.value)}>
                {colours && (
                  <option value={UNKNOWN} disabled>
                    Choose a colour
                  </option>
                )}
                {models.map((m) => (
                  <option key={m}>{m}</option>
                ))}
                <option value={OTHER}>{colours ? 'Another colour' : 'Another one'}</option>
                {!colours && <option value={UNKNOWN}>I don’t know</option>}
              </select>
            )}
          </Field>
        )}
        {type && (model === OTHER || !models.length) && (
          <Field
            label={colours ? 'Which colour?' : 'Which model?'}
            soft={model === OTHER ? '' : 'optional'}
            required={model === OTHER}
            maxLength={60}
            autoComplete="off"
            value={otherModel}
            onChange={(e) => setOtherModel(e.target.value)}
          />
        )}
        {type && (
          <NoteField
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={type.group === 'clothing' ? hintFor(type) : 'For example: black, with a cover'}
            hint="People see this after you say yes."
          />
        )}
        {type && !type.consumable && (
          <Switch
            label="They can keep it"
            note="You don’t get it back. After you hand it over, we remove it from your list."
            on={giveaway}
            onChange={setGiveaway}
          />
        )}
        {canBook && !giveaway && (
          <Switch
            label="Let people ask for it for later"
            note="For example, for tomorrow. We ask you each time."
            on={bookable}
            onChange={setBookable}
          />
        )}
        {type?.discreet && (
          <p className="empty">This is private. To get requests for it, turn on “Private requests” in Account.</p>
        )}
        <Problem error={problem} />
        <button className="go" disabled={busy}>
          {busy ? 'Saving…' : item ? 'Save' : 'Add item'}
        </button>
        {item && (
          <SureButton
            disabled={busy}
            ask={`Remove your ${lower(item.name)}?`}
            why="People can’t ask you for it any more."
            sure="Yes, remove it"
            onSure={remove}
          >
            Remove this item
          </SureButton>
        )}
      </form>
    </Page>
  );
}

// Something that is not in the list. First we show what is almost the same, and then an admin decides.
export function Suggest({ lend }) {
  const { send } = useData(),
    { run, busy, problem } = useAction(),
    [name, setName] = useState(''),
    [group, setGroup] = useState(null),
    [missing, setMissing] = useState(''),
    [answer, setAnswer] = useState(null);
  const back = lend ? '/items/new' : '/';
  const ask = (sure) =>
    run(async () => setAnswer(await send('POST', '/item-types/suggestions', { name, group, sure })));
  const submit = (event) => {
    event.preventDefault();
    if (group) ask(false);
    else setMissing('Choose a group.');
  };

  if (answer?.sent)
    return (
      <Page
        id="sent"
        back={back}
        title="We sent it to the admin"
        lead={`You can use “${name.trim()}” after an admin adds it. My items shows the answer.`}
      >
        <div className="end">
          <Go onClick={() => go(lend ? '/items' : '/')}>OK</Go>
        </div>
      </Page>
    );
  if (answer)
    return (
      <Page id="similar" back={back} title={answer.same ? 'This is already in the list' : 'Is it one of these?'}>
        <div>
          {answer.similar.map((t) => (
            <Row
              key={t.id}
              to={lend ? `/items/new/${t.id}` : `/ask/${t.id}`}
              picture={<Sticker item={t.name} />}
              title={t.name}
            />
          ))}
        </div>
        <div className="end">
          <Problem error={problem} />
          {!answer.same && (
            <Go plain disabled={busy} onClick={() => ask(true)}>
              No, “{name.trim()}” is different
            </Go>
          )}
          <Go plain onClick={() => setAnswer(null)}>
            Change the name
          </Go>
        </div>
      </Page>
    );
  return (
    <Page
      id="suggest"
      back={back}
      title="What is missing?"
      lead="An admin adds it, so everyone on the campus can use it."
    >
      <form className="form" onSubmit={submit}>
        <Field
          label="Name of the item"
          required
          minLength={2}
          maxLength={40}
          pattern=".*\S.*"
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
          hint="Only the item, for example “Kettle”. No brand."
        />
        <Choices
          legend="Group"
          name="group"
          value={group}
          onChange={(g) => {
            setGroup(g);
            setMissing('');
          }}
          problem={missing}
          className="chips three"
          options={Object.entries(GROUPS).map(([id, g]) => [id, g.name])}
        />
        <Problem error={problem} />
        <button className="go" disabled={busy}>
          {busy ? 'Checking…' : 'Send to the admin'}
        </button>
      </form>
    </Page>
  );
}
