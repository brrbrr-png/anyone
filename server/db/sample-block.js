// Fills a block with made-up students and items. No real people.
import { transaction } from '../src/db.js';
import { addAllItemTypes, ITEM_TYPES } from './item-types.js';

const NAMES = ['Asha', 'Ravi', 'Meera', 'Kabir', 'Divya', 'Arjun', 'Fatima', 'Rohan', 'Sneha', 'Joseph', 'Priya', 'Imran'];

// [name, share of students who own one, discreet, consumable]
const TYPES = [
  // Illustrative ownership shares for demo data, not measured student ownership rates.
  ['Scientific calculator', 0.35],
  ['Screwdriver set', 0.18], ['Formal shoes', 0.12], ['Blazer', 0.10],
  ['Weighing scale', 0.16], ['Iron', 0.12], ['Steamer', 0.08],
  ['HDMI cable', 0.10], ['Laptop charger', 0.25], ['Type-C charger', 0.45],
  ['Extension board', 0.20], ['Multimeter', 0.05], ['Projector', 0],
];

// Not every calculator will do, so some items have different models. The others have none.
const MODELS = {
  'Scientific calculator': ['Casio fx-991EX', 'Casio fx-82MS', 'Casio fx-991ES Plus'],
  'Laptop charger': ['USB-C, 65 W', 'Dell round pin, 65 W', 'HP blue pin, 65 W'],
  'HDMI cable': ['2 m'],
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];

// The kinds without a share above. About one student in eight has each of them.
const OTHERS = ITEM_TYPES.filter(({ name }) => !TYPES.some(([type]) => type === name)).map(({ name }) => [name, 0.12]);
const PLACES = ['Library', 'Academic Block 2', 'Academic Block 4', 'Academic Block 5', 'Food Court 1', 'Food Court 2', 'Student Plaza'];
const NOTES = ['Works well', 'A little old, but it works', 'Please keep it dry', '', '', ''];

export async function addItemTypes(db) {
  for (const [type, , discreet = false, consumable = false] of TYPES)
    await db.query(`INSERT INTO item_types (name, discreet, consumable) VALUES ($1, $2, $3)
                    ON CONFLICT (name) WHERE block_id IS NULL DO NOTHING`, [type, discreet, consumable]);
  await addAllItemTypes(db);
}

export function createSampleBlock(pool, { name = 'Sample Block', students = 120, speedup = 1 } = {}) {
  return transaction(pool, async (db) => {
    const { rows: [block] } = await db.query('INSERT INTO blocks (name, speedup, demo) VALUES ($1, $2, true) RETURNING *', [name, speedup]);

    await addItemTypes(db);
    const { rows: types } = await db.query('SELECT * FROM item_types WHERE block_id IS NULL');
    const typeId = (type) => types.find((t) => t.name === type).id;

    // Rooms run 101-110, 201-210 and so on. The first student is the block's admin.
    const people = Array.from({ length: students }, (_, i) => {
      const room = (Math.floor(i / 10) + 1) * 100 + (i % 10) + 1;
      return { name: NAMES[i % NAMES.length], room: String(room), email: `room${room}.block${block.id}@example.edu`,
        role: i === 0 ? 'admin' : 'student', discreet: Math.random() < 0.4 };
    });
    const { rows: users } = await db.query(
      `INSERT INTO users (block_id, name, room, email, role, discreet_helper)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::boolean[]) RETURNING *`,
      [block.id, people.map((p) => p.name), people.map((p) => p.room), people.map((p) => p.email),
        people.map((p) => p.role), people.map((p) => p.discreet)]);

    await db.query('UPDATE users SET spots = ARRAY[($2::text[])[1 + id % $3], ($2::text[])[1 + (id + 3) % $3]] WHERE block_id = $1', [block.id, PLACES, PLACES.length]);

    // The first four live in the same hostel, and the next one does not. The demo shows these five.
    const { rows: areas } = await db.query(`INSERT INTO areas (block_id, name) VALUES ($1, 'Block 14'), ($1, 'Block 15') RETURNING id`, [block.id]);
    await db.query('UPDATE users u SET area_id = x.area FROM unnest($1::int[], $2::int[]) x(id, area) WHERE u.id = x.id',
      [users.map((u) => u.id), users.map((u, i) => areas[i < 4 ? 0 : i % 2 ? 0 : 1].id)]);

    const items = [];
    for (const user of users)
      for (const [type, share] of [...TYPES, ...OTHERS])
        if (Math.random() < share) items.push({ type: typeId(type), owner: user.id, club: null, bookable: Math.random() < 0.3 });
    items.push({ type: typeId('Projector'), owner: users[1].id, club: 'Film Club', bookable: true });
    items.push({ type: typeId('Multimeter'), owner: users[2].id, club: 'Robotics Club', bookable: true });
    await db.query(
      `INSERT INTO items (type_id, owner_id, club, bookable, model, note)
       SELECT * FROM unnest($1::int[], $2::int[], $3::text[], $4::boolean[], $5::text[], $6::text[])`,
      [items.map((i) => i.type), items.map((i) => i.owner), items.map((i) => i.club), items.map((i) => i.bookable),
        items.map((i) => pick(MODELS[types.find((t) => t.id === i.type).name] ?? [''])), items.map(() => pick(NOTES))]);

    await addPastAnswers(db, users, typeId('Iron'));
    return { block, users, types };
  });
}

// Some old answers, so the app already knows who usually helps.
async function addPastAnswers(db, users, type) {
  const { rows: asks } = await db.query(
    `INSERT INTO asks (asker_id, type_id, minutes, status, round, created_at)
     SELECT asker, $2, 60, 'expired', 1, now() - interval '3 days' FROM unnest($1::int[]) AS asker RETURNING id, asker_id`,
    [Array.from({ length: 40 }, () => pick(users).id), type]);
  const helpful = new Map(users.map((u) => [u.id, Math.random() * 0.8]));
  const answers = new Map();
  for (const ask of asks)
    for (let i = 0; i < 6; i++) {
      const user = pick(users);
      if (user.id !== ask.asker_id)
        answers.set(`${ask.id}-${user.id}`, [ask.id, user.id, Math.random() < helpful.get(user.id) ? 'yes' : pick(['no', 'ignored'])]);
    }
  const rows = [...answers.values()];
  await db.query(
    `INSERT INTO pings (ask_id, user_id, status, reason, sent_at)
     SELECT a, u, s, 'Sample history', now() - interval '3 days' FROM unnest($1::int[], $2::int[], $3::text[]) AS t(a, u, s)`,
    [rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2])]);
}
