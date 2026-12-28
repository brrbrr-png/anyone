// What the website adds to the server's list of items: pictures, colours, and the places on the small map.
import { BLUE, GREEN, ORANGE, PINK, PURPLE, RED, YELLOW } from './art/drawings.js';

// One colour for each group. The hint shows what a useful description looks like.
export const GROUPS = {
  study: { name: 'Study', picture: 'book', color: PURPLE, hint: 'For example: it must solve matrices' },
  electronics: { name: 'Electronics', picture: 'phones', color: PINK, hint: 'For example: round pin, for a Dell laptop' },
  clothing: { name: 'Clothing', picture: 'shirt', color: BLUE, hint: 'For example: size M, white' },
  sports: { name: 'Sports', picture: 'bat', color: GREEN, hint: 'For example: with a ball' },
  room: { name: 'Room', picture: 'lamp', color: YELLOW, hint: 'For example: a large one' },
  care: { name: 'Care', picture: 'care', color: ORANGE, hint: 'For example: a digital one' },
};

const PICTURES = {
  'Scientific calculator': 'calc', Drafter: 'drafter', Textbook: 'book', Stapler: 'stapler', 'Drawing board': 'drawboard',
  'Laptop charger': 'charger', 'Type-C charger': 'typec', Headphones: 'phones', Multimeter: 'meter', 'Extension board': 'board', 'HDMI cable': 'hdmi', Projector: 'projector',
  'Lab coat': 'coat', Blazer: 'blazer', 'Formal shirt': 'formal', Tie: 'tie', Raincoat: 'raincoat',
  'Cricket bat': 'bat', Football: 'football', 'Badminton racket': 'racket', 'Skipping rope': 'rope',
  Umbrella: 'brolly', Iron: 'iron', 'Table lamp': 'lamp', Bucket: 'bucket', 'Screwdriver set': 'screws',
  'Hot water bag': 'hotbag', Thermometer: 'thermo', 'Sanitary pad': 'pad',
};
// An item without its own drawing shows a plain box.
export const pictureOf = (item) => PICTURES[item] ?? 'parcel';

export const POPULAR = ['Scientific calculator', 'Laptop charger', 'Lab coat', 'Umbrella'];

// The places on the map: name, usual spot, x, y, and the colour of the roof. The sports ground has no roof.
export const PLACES = {
  block14: { name: 'Block 14', spot: 'Main door', x: 62, y: 84, roof: RED },
  library: { name: 'Library', spot: 'Main door', x: 180, y: 72, roof: PURPLE },
  canteen: { name: 'Canteen', spot: 'Near the counter', x: 298, y: 84, roof: ORANGE },
  lab: { name: 'Main lab', spot: 'Ground floor', x: 62, y: 178, roof: BLUE },
  ground: { name: 'Sports ground', spot: 'Gate', x: 180, y: 186 },
  gate: { name: 'Main gate', spot: 'Inside', x: 298, y: 178, roof: YELLOW },
};
export const DEFAULT_PLACE = 'library';

// A place is saved as text, such as "Library, main door". These two change it to { id, spot } and back.
export const placeText = ({ id, spot }) => [PLACES[id].name, spot.trim()].filter(Boolean).join(', ').slice(0, 60);
export function readPlace(text) {
  const [name, ...rest] = (text ?? '').split(','), id = Object.keys(PLACES).find((key) => PLACES[key].name === name.trim());
  return id ? { id, spot: rest.join(',').trim() } : { id: DEFAULT_PLACE, spot: PLACES[DEFAULT_PLACE].spot };
}
