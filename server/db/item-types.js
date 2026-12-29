// Every kind of item that people can list or ask for, in six groups. The website draws a picture for each one.
export const GROUPS = {
  study: ['Scientific calculator', 'Drafter', 'Textbook', 'Stapler', 'Drawing board'],
  electronics: ['Laptop charger', 'Type-C charger', 'Headphones', 'Multimeter', 'Extension board', 'HDMI cable', 'Projector'],
  clothing: ['Lab coat', 'Blazer', 'Kurta', 'Saree', 'Formal shirt', 'Formal shoes', 'Tie', 'Raincoat'],
  sports: ['Cricket bat', 'Football', 'Badminton racket', 'Skipping rope'],
  room: ['Umbrella', 'Iron', 'Steamer', 'Table lamp', 'Bucket', 'Screwdriver set', 'Weighing scale'],
  care: ['Hot water bag', 'Thermometer', 'Sanitary pad'],
};

// Not every calculator will do, so some items have different models. For clothes, the choice is the colour.
// The first ones are what people need most often.
const COLOURS = ['Black', 'Blue', 'White', 'Grey', 'Brown', 'Beige', 'Maroon', 'Red', 'Pink', 'Orange', 'Yellow', 'Green', 'Purple'];
export const MODELS = {
  'Scientific calculator': ['Casio fx-991ES Plus', 'Casio fx-991EX'],
  'Laptop charger': ['Type-C', 'MacBook (magnetic)'],
  Blazer: COLOURS, Kurta: COLOURS, 'Formal shirt': COLOURS,
  Saree: ['Black', 'White', 'Golden', 'Red', 'Maroon', 'Pink', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Grey', 'Brown', 'Beige', 'Silver'],
  'Formal shoes': ['Black', 'Brown', 'White', 'Grey', 'Blue'],
};

// Who can see and lend an item:
//   women   only women see it, and only women are asked
//   same    everyone sees it, but we ask people of the same gender, because the fit is different
//   all     everyone. This is the normal case
const AUDIENCE = { Saree: 'women', 'Sanitary pad': 'women', Blazer: 'same', Kurta: 'same', 'Formal shirt': 'same', 'Formal shoes': 'same' };

// Private items are given away, and only people who offered to help with them are asked.
const PRIVATE = ['Sanitary pad'];

export const ITEM_TYPES = Object.entries(GROUPS).flatMap(([group, names]) => names.map((name) => ({
  name, group, models: MODELS[name] ?? [], audience: AUDIENCE[name] ?? 'all', discreet: PRIVATE.includes(name), consumable: PRIVATE.includes(name) })));

// Adds what is missing, and brings the groups, models and audience of the others up to date.
export async function addAllItemTypes(db) {
  for (const { name, group, models, audience, discreet, consumable } of ITEM_TYPES)
    await db.query(`INSERT INTO item_types (name, group_name, models, discreet, consumable, audience) VALUES ($1, $2, $3, $4, $5, $6)
                    ON CONFLICT (name) WHERE block_id IS NULL DO UPDATE SET group_name = $2, models = $3, audience = $6`, [name, group, models, discreet, consumable, audience]);
}
