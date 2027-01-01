// Small icons, and the bus route that shows how far a loan is.
import gsap from 'gsap';
import {
  BLUE,
  box,
  CREAM,
  dot,
  form,
  GREEN,
  ICONS,
  INK,
  RUST,
  PINK,
  NAVY,
  RED,
  SMALL,
  sticker,
  GOLD,
} from './drawings.js';
import { calm } from './bag.js';

// Names and places come from people, so they are made safe before they go into a picture.
export const safe = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const iconArt = (name) =>
  SMALL[name]
    ? {
        size: 28,
        inner: `<g class="drop" transform="translate(1.4 1.4)">${SMALL[name]}</g>${SMALL[name]}`,
        sticker: true,
      }
    : { size: 24, inner: ICONS[name] };

// The route is a board-game track. The bus is always at the present stop.
const LINE = 'M36 22V118Q36 128 44 136L76 164Q84 171 84 182V270Q84 281 76 289L56 305Q48 312 48 322V338',
  STOPS = [
    [36, 28],
    [36, 104],
    [84, 188],
    [84, 262],
    [48, 332],
  ];
// A loan has five stops. An item that people keep has three, on the same road.
const stopsOf = (count) => (count === 3 ? [STOPS[0], STOPS[2], STOPS[4]] : STOPS);
const RIDER = sticker(
  () => form('M20 4V-10Q20 -21 31 -21T42 -10V4Z') + '<path d="M26 -20v-3a5 5 0 0 1 10 0v3" fill="none"/>',
  form('M20 4V-10Q20 -21 31 -21T42 -10V4Z', BLUE) +
    form('M26.500 -21v-2a4.500 4.500 0 0 1 9 0v2') +
    form('M19.500 -9Q19.500 -21 31 -21T42.500 -9V-7H19.500Z', NAVY) +
    box(28.5, -8.5, 5, 4, 1, GOLD),
  { w: 5, edge: 2, depth: 2 },
);
export const BUS = `<g class="bus"><g class="ride"><g transform="translate(-33 -24)">${RIDER}${sticker(
  () => form('M4 9Q4 3 10 3H52Q58 3 60 9L64 24V38H4Z') + dot(17, 39, 7) + dot(50, 39, 7),
  form('M4 9Q4 3 10 3H52Q58 3 60 9L64 24V38H4Z', GOLD) +
    form('M4 9Q4 3 10 3H52Q58 3 59.500 8H4Z', RUST) +
    box(8, 11, 11, 10, 1.5, BLUE) +
    box(22, 11, 11, 10, 1.5, BLUE) +
    form('M37 11H56L60 24H37Z', CREAM) +
    box(4, 25, 60, 4, 0, RED) +
    box(4, 29, 60, 3, 0, PINK) +
    dot(17, 39, 7, INK) +
    dot(17, 39, 3, CREAM) +
    dot(50, 39, 7, INK) +
    dot(50, 39, 3, CREAM) +
    dot(62, 34, 1.8, CREAM),
  { w: 6, edge: 2, depth: 3 },
)}</g></g></g>`;
const track = (color, width, extra = '') =>
  `<path d="${LINE}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" ${extra}/>`;
export function route(stops, at) {
  const spots = stopsOf(stops.length);
  return `<div class="route-box"><svg width="350" height="360" viewBox="0 0 350 360" aria-hidden="true"><g transform="translate(3.500 3.500)">${track(INK, 30, 'stroke-linecap="round"')}</g>${track(INK, 30, 'stroke-linecap="round"')}${track(CREAM, 27, 'stroke-linecap="round"')}${track(GREEN, 27, 'class="past"')}${track(INK, 27, 'stroke-dasharray="1.200 17.800"')}
    ${spots.map(([x, y], i) => (i < at ? `<circle cx="${x + 2}" cy="${y + 2.5}" r="16" fill="${INK}"/><circle cx="${x}" cy="${y}" r="15" fill="${GOLD}" stroke="${INK}" stroke-width="2"/><path d="M${x - 7} ${y}l5 5.500 9-10.500" fill="none" stroke="${INK}" stroke-width="3.600" stroke-linecap="round" stroke-linejoin="round"/>` : `<circle cx="${x}" cy="${y}" r="13" fill="${CREAM}" stroke="${INK}" stroke-width="2"/><circle cx="${x}" cy="${y}" r="5" fill="none" stroke="${INK}" stroke-width="1.300"/>`)).join('')}${BUS}</svg>
    <ol>${stops.map(([name, note], i) => `<li class="stop ${i < at ? 'done' : i === at ? 'now' : ''}" ${i === at ? 'aria-current="step"' : ''} style="left:${spots[i][0] + 50}px;top:${spots[i][1]}px;width:${350 - spots[i][0] - 50}px">${safe(name)}${note ? `<small>${safe(note)}</small>` : ''}</li>`).join('')}</ol></div>`;
}
export function driveBus(root, from, to, count) {
  const spots = stopsOf(count);
  const past = root.querySelector('.past'),
    bus = root.querySelector('.bus'),
    total = past.getTotalLength();
  const lengthAt = ([, y]) => {
    let l = 0;
    while (l < total && past.getPointAtLength(l).y < y) l += 1;
    return Math.min(l, total);
  };
  const place = (l) => {
    const p = past.getPointAtLength(l);
    bus.setAttribute('transform', `translate(${p.x} ${p.y})`);
    past.setAttribute('stroke-dasharray', `${l} ${total}`);
  };
  const end = lengthAt(spots[to]);
  if (calm || from === to) return place(end);
  const trip = { l: lengthAt(spots[from]) };
  place(trip.l);
  const ride = root.querySelector('.ride');
  gsap
    .timeline({ delay: 0.25 })
    .to(ride, { rotation: -7, x: -4, transformOrigin: '50% 90%', duration: 0.2 }) // it leans back, then it goes
    .to(trip, { l: end, duration: 1.1, ease: 'power2.inOut', onUpdate: () => place(trip.l) })
    .to(ride, { rotation: 5, duration: 0.16, yoyo: true, repeat: 5 }, '<')
    .to(ride, { y: -4, duration: 0.1, yoyo: true, repeat: 9 }, '<')
    .to(ride, { rotation: 0, x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1.2,.4)' });
}
