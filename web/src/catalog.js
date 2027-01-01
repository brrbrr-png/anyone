// What the website adds to the server's list of items: pictures, colours, and the places on the small map.
import { BLUE, GOLD, GREEN, NAVY, PINK, RED, RUST } from './art/drawings.js';

// One light colour for each group. The hint shows what a useful description looks like.
export const GROUPS = {
  study: { name: 'Study', picture: 'book', color: '#CED3DE', hint: 'For example: it must solve matrices' },
  electronics: { name: 'Electronics', picture: 'phones', color: '#F2E8E6', hint: 'For example: 65 W' },
  clothing: { name: 'Clothing', picture: 'shirt', color: '#DCE5EC', hint: 'For example: size M' },
  sports: { name: 'Sports', picture: 'bat', color: '#D5DEDA', hint: 'For example: with a ball' },
  room: { name: 'Room', picture: 'lamp', color: '#F8ECD4', hint: 'For example: a large one' },
  care: { name: 'Care', picture: 'care', color: '#EEDDD2', hint: 'For example: a digital one' },
};

const PICTURES = {
  'Scientific calculator': 'calc',
  Drafter: 'drafter',
  Textbook: 'book',
  Stapler: 'stapler',
  'Drawing board': 'drawboard',
  'Laptop charger': 'charger',
  'Type-C charger': 'typec',
  Headphones: 'phones',
  Multimeter: 'meter',
  'Extension board': 'board',
  'HDMI cable': 'hdmi',
  Projector: 'projector',
  'Lab coat': 'coat',
  Blazer: 'blazer',
  'Formal shirt': 'formal',
  Kurta: 'kurta',
  Saree: 'saree',
  'Formal shoes': 'shoes',
  Tie: 'tie',
  Raincoat: 'raincoat',
  'Cricket bat': 'bat',
  Football: 'football',
  'Badminton racket': 'racket',
  'Skipping rope': 'rope',
  Umbrella: 'brolly',
  Iron: 'iron',
  Steamer: 'steamer',
  'Weighing scale': 'scale',
  'Table lamp': 'lamp',
  Bucket: 'bucket',
  'Screwdriver set': 'screws',
  'Hot water bag': 'hotbag',
  Thermometer: 'thermo',
  'Sanitary pad': 'pad',
};
// An item without its own drawing shows a plain box.
export const pictureOf = (item) => PICTURES[item] ?? 'parcel';

// For these, the choice is a colour. For the others with a choice, it is a model.
const COLOURED = ['Blazer', 'Kurta', 'Saree', 'Formal shirt', 'Formal shoes'];
export const hasColours = (item) => COLOURED.includes(item);
// The item with its colour or model: "Black blazer", "Laptop charger, Type-C", or only "Casio fx-991EX".
export function fullName({ item, model }) {
  if (!model) return item;
  if (hasColours(item)) return `${model} ${item.toLowerCase()}`;
  return item === 'Scientific calculator' ? model : `${item}, ${model}`;
}

export const GENDERS = [
  ['female', 'Female'],
  ['male', 'Male'],
];
export const GENDER_WHY =
  'We use this only for clothes, private items and hostels. Other students don’t see it. Only an admin can change it later.';

// An example for the description. Most items use the one of their group.
const HINTS = {
  'Formal shoes': 'For example: size 8',
  Tie: 'For example: a dark one',
  'Sanitary pad': 'For example: two, if possible',
};
export const hintFor = (type) => HINTS[type.name] ?? GROUPS[type.group]?.hint;

// What we ask a new student about. Clothes are not here, because each one also needs a colour.
export const FIRST_ITEMS = [
  'Iron',
  'Umbrella',
  'Scientific calculator',
  'Laptop charger',
  'Extension board',
  'HDMI cable',
  'Screwdriver set',
  'Lab coat',
];

export const POPULAR = ['Scientific calculator', 'Laptop charger', 'Lab coat', 'Umbrella'];

// The places on the map: name, usual spot, x, y, and the colour of the roof. The plaza is open, so it has no roof.
export const PLACES = {
  library: { name: 'Library', spot: 'Main door', x: 62, y: 178, roof: NAVY },
  academic2: { name: 'Academic Block 2', spot: 'Main door', x: 121, y: 84, roof: RED },
  academic4: { name: 'Academic Block 4', spot: 'Main door', x: 239, y: 84, roof: BLUE },
  academic5: { name: 'Academic Block 5', spot: 'Main door', x: 298, y: 178, roof: GOLD },
  food1: { name: 'Food Court 1', spot: 'Near the counter', x: 121, y: 272, roof: RUST },
  food2: { name: 'Food Court 2', spot: 'Near the counter', x: 239, y: 272, roof: PINK },
  plaza: { name: 'Student Plaza', spot: 'In the middle', x: 180, y: 178 },
};
export const ELSEWHERE = 'other'; // a place that is not on the map, in the person's own words
export const MAX_SPOTS = 3; // the same as on the server
export const placeId = (name) => Object.keys(PLACES).find((key) => PLACES[key].name === name.trim());
export const firstPlace = (id = 'library') => ({ id, spot: PLACES[id]?.spot ?? '' });

// A place is saved as text, such as "Library, main door". These two change it to { id, spot } and back.
export const placeText = ({ id, spot }) => [PLACES[id]?.name, spot.trim()].filter(Boolean).join(', ').slice(0, 60);
export function readPlace(text) {
  if (!text) return firstPlace();
  const [name, ...rest] = text.split(','),
    id = placeId(name);
  return id ? { id, spot: rest.join(',').trim() } : { id: ELSEWHERE, spot: text };
}
