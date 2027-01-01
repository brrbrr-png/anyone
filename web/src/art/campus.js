// A small campus map. The backpack jumps to the place that you choose.
import gsap from 'gsap';
import { PLACES } from '../catalog.js';
import { Bag, calm, show } from './bag.js';
import { BLUE, box, CREAM, dot, form, INK, sticker } from './drawings.js';
import { svgIn } from './scenes.js';

export function campus(place) {
  const road = (color, width, extra = '') =>
    `<path d="M121 84H239M62 178H298M121 272H239M180 84V272" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" ${extra}/>`;
  const house = (x, y, roof) =>
    `<g transform="translate(${x - 29} ${y - 46})">${sticker(() => form('M4 16L12 6H54V38L46 46H4Z'), form('M46 16L54 6V38L46 46Z', INK) + form('M4 16L12 6H54L46 16Z', roof) + box(4, 16, 42, 30, 0, CREAM) + [9, 33].map((n) => box(n, 21, 8, 8, 1, BLUE)).join('') + box(20, 31, 10, 15, 0, roof), { w: 5, edge: 1.6, depth: 2.5 })}</g>`;
  const field = (x, y) =>
    `<g transform="translate(${x - 38} ${y - 38})">${sticker(() => box(4, 6, 68, 34, 15), box(4, 6, 68, 34, 15, '#8DBB7C') + dot(38, 23, 8), { w: 5, edge: 1.6, depth: 2.5 })}</g>`;
  return `<svg class="actor map" viewBox="0 0 360 324" aria-hidden="true">${road(INK, 21)}${road(CREAM, 18)}${road(INK, 1.4, 'stroke-dasharray="6 6"')}
    ${Object.entries(PLACES)
      .map(
        ([id, { name, x, y, roof }]) =>
          `<g data-place="${id}" class="${id === place ? 'on' : ''}"><rect x="${x - 56}" y="${y - 50}" width="112" height="76" fill="transparent"/>${roof ? house(x, y, roof) : field(x, y)}<rect x="${x - name.length * 3.1 - 6}" y="${y + 5}" width="${name.length * 6.2 + 12}" height="16" rx="8" class="tag"/><text x="${x}" y="${y + 16.5}" font-size="10.500" font-weight="700" text-anchor="middle" class="name">${name}</text></g>`,
      )
      .join('')}</svg>`;
}
const OUTSIDE = { x: 24, y: 290 }; // a place that is not on the map
export function stand(el, place) {
  const { x, y } = PLACES[place] ?? OUTSIDE;
  return show(new Bag(svgIn(el, 'map'), { x: x + 28, ground: y + 2, size: 0.16 }));
}
export function jumpTo(m, place) {
  const { x, y } = PLACES[place] ?? OUTSIDE,
    s = m.s,
    way = x + 28 < s.x ? -1 : 1;
  if (calm) {
    s.x = x + 28;
    s.ground = y + 2;
    return;
  }
  gsap.killTweensOf(s);
  gsap
    .timeline()
    .to(s, { sy: 0.86, sx: 1.08, turn: way * 0.6, duration: 0.1, ease: 'power2.out' })
    .to(s, { x: x + 28, ground: y + 2, duration: 0.42, ease: 'sine.inOut' })
    .to(s, { sy: 1, sx: 1, duration: 0.1 }, '<')
    .to(s, { y: 260, duration: 0.21, yoyo: true, repeat: 1, ease: 'power2.out' }, '<')
    .to(s, { sy: 0.86, sx: 1.08, duration: 0.07 })
    .to(s, { sy: 1, sx: 1, y: 0, turn: 0.3, duration: 0.35, ease: 'power3.out' });
}
