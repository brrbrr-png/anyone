// Every kind of item that people can list or ask for, in six groups. The website draws a picture for each one.
export const GROUPS = {
  study: ['Scientific calculator', 'Drafter', 'Textbook', 'Stapler', 'Drawing board'],
  electronics: ['Laptop charger', 'Type-C charger', 'Headphones', 'Multimeter', 'Extension board', 'HDMI cable', 'Projector'],
  clothing: ['Lab coat', 'Blazer', 'Formal shirt', 'Formal shoes', 'Tie', 'Raincoat'],
  sports: ['Cricket bat', 'Football', 'Badminton racket', 'Skipping rope'],
  room: ['Umbrella', 'Iron', 'Steamer', 'Table lamp', 'Bucket', 'Screwdriver set', 'Weighing scale'],
  care: ['Hot water bag', 'Thermometer', 'Sanitary pad'],
};

// Not every calculator will do, so some items have different models.
const MODELS = {
  'Scientific calculator': ['Casio fx-991EX', 'Casio fx-82MS', 'Casio fx-991ES Plus'],
  'Laptop charger': ['USB-C, 65 W', 'Dell round pin, 65 W', 'HP blue pin, 65 W'],
};

// Private items are given away, and only people who offered to help with them are asked.
const PRIVATE = ['Sanitary pad'];

export const ITEM_TYPES = Object.entries(GROUPS).flatMap(([group, names]) => names.map((name) => ({
  name, group, models: MODELS[name] ?? [], discreet: PRIVATE.includes(name), consumable: PRIVATE.includes(name) })));

// Adds what is missing, and brings the groups and models of the others up to date.
export async function addAllItemTypes(db) {
  for (const { name, group, models, discreet, consumable } of ITEM_TYPES)
    await db.query(`INSERT INTO item_types (name, group_name, models, discreet, consumable) VALUES ($1, $2, $3, $4, $5)
                    ON CONFLICT (name) WHERE block_id IS NULL DO UPDATE SET group_name = $2, models = $3`, [name, group, models, discreet, consumable]);
}
