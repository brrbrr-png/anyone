// The things I can lend.
import { useCallback, useEffect, useState } from 'react';
import { GROUPS } from '../catalog.js';
import { useAction, useData } from '../data.jsx';
import { time } from '../format.js';
import { go } from '../router.js';
import { Field, Go, ItemStage, NoteField, Page, Problem, Row, Sticker, SureButton, Switch } from '../ui.jsx';

function useItems() {
  const { send } = useData(), [items, setItems] = useState(null), [problem, setProblem] = useState(null);
  const load = useCallback(() => send('GET', '/items').then(setItems).catch(setProblem), [send]);
  useEffect(() => { load(); }, [load]);
  return { items, problem };
}

export function Items() {
  const { home } = useData(), { items, problem } = useItems();
  const out = (item) => home.lending.find((b) => b.item === item.name && b.model === item.model && ['out', 'late'].includes(b.status));
  return (
    <Page id="items" tab="/items" title="My items" lead="We ask you each time. You can always say no.">
      <Problem error={problem} />
      <div>
        {items?.map((item) => <Row key={item.id} to={`/items/${item.id}`} picture={<Sticker item={item.name} />} title={item.club ? `${item.name} (${item.club})` : item.name}
          note={out(item) ? `With ${out(item).person} until ${time(out(item).ends)}` : [item.model, item.note].filter(Boolean).join('. ') || 'Add a description'} />)}
        {items?.length === 0 && <p className="empty">You have no items here yet. Add one, and help someone today.</p>}
      </div>
      <div className="end"><Go onClick={() => go('/items/new')}>Add an item</Go></div>
    </Page>
  );
}

const OTHER = 'other', UNKNOWN = '';
export function ItemForm({ id }) {
  const { types } = useData(), { items, problem } = useItems(), item = items?.find((i) => i.id === id);
  if (problem) return <Page id="item" back="/items" title="My items"><Problem error={problem} /></Page>;
  if (!types || !items) return null;
  if (id && !item) return <Page id="missing" back="/items" title="This item is not on your list" />;
  return <Form key={id} item={item} types={types} />;
}

function Form({ item, types }) {
  const { act } = useData(), { run, busy, problem } = useAction();
  const [typeId, setTypeId] = useState(item?.typeId ?? ''), type = types.find((t) => t.id === +typeId), models = type?.models ?? [];
  const own = item?.model && !models.includes(item.model);
  const [model, setModel] = useState(own ? OTHER : item?.model ?? UNKNOWN), [otherModel, setOtherModel] = useState(own ? item.model : '');
  const [note, setNote] = useState(item?.note ?? ''), [bookable, setBookable] = useState(item?.bookable ?? true);
  const canBook = type && !type.discreet && !type.consumable;

  const save = (event) => {
    event.preventDefault();
    run(async () => {
      const body = { model: model === OTHER || !models.length ? otherModel : model, note, bookable: Boolean(bookable && canBook) };
      await (item ? act('PATCH', `/items/${item.id}`, body) : act('POST', '/items', { typeId: +typeId, ...body }));
      go('/items', { replace: true });
    });
  };
  const remove = () => run(async () => { await act('DELETE', `/items/${item.id}`); go('/items', { replace: true }); });

  return (
    <Page id="item" back="/items" title={item ? item.name : 'What can you lend?'} stage={type && <ItemStage item={type.name} />}>
      <form className="form" onSubmit={save}>
        {!item && <Field label="Item">{(about) => (
          <select {...about} required value={typeId} onChange={(e) => { setTypeId(e.target.value); setModel(UNKNOWN); setOtherModel(''); }}>
            <option value="" disabled>Choose an item</option>
            {Object.entries(GROUPS).map(([group, { name }]) => (
              <optgroup key={group} label={name}>{types.filter((t) => t.group === group).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>))}
          </select>)}</Field>}
        {models.length > 0 && <Field label="Model">{(about) => (
          <select {...about} value={model} onChange={(e) => setModel(e.target.value)}>
            {models.map((m) => <option key={m}>{m}</option>)}<option value={OTHER}>Another one</option><option value={UNKNOWN}>I don’t know</option>
          </select>)}</Field>}
        {type && (model === OTHER || !models.length) && <Field label="Which model?" soft={model === OTHER ? '' : 'optional'} required={model === OTHER} maxLength={60}
          autoComplete="off" value={otherModel} onChange={(e) => setOtherModel(e.target.value)} />}
        {type && <NoteField value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: black, with a cover" hint="People see this after you say yes." />}
        {canBook && <Switch label="Let people book it for later" note={item?.club ? 'You look after this for a club, so a booking needs no yes from you.' : 'We still ask you first.'} on={bookable} onChange={setBookable} />}
        {type?.discreet && <p className="empty">This is private. To get requests for it, turn on “Private requests” in Account.</p>}
        <Problem error={problem} />
        <button className="go" disabled={busy}>{busy ? 'Saving…' : item ? 'Save' : 'Add item'}</button>
        {item && <SureButton disabled={busy} sure="Yes, remove it" onSure={remove}>Remove this item</SureButton>}
      </form>
    </Page>
  );
}
