// Waiting for a yes. The rings lie on the ground, and the mascot walks from person to person with a magnifying glass.
import gsap from 'gsap';
import { CREAM, DRAW, INK, YELLOW } from './drawings.js';
import { calm, Mascot, show } from './mascot.js';
import { svgIn } from './scenes.js';

const FLAT = .74, MID = 170;
const RINGS = [[84, 5], [138, 20]]; // [size, places for people]
// Who it visits on each ring. Those places fill first, so it never looks at an empty one.
const WALK = [[1, 2, 3], [16, 20, 23]];
const ORDER = RINGS.map(([, n], i) => { const first = WALK[i].map((k) => k % n); return [...first, ...Array.from({ length: n }, (_, k) => k).filter((k) => !first.includes(k))]; });
const SECONDS = 1.5; // for each visit

const spot = (i, a) => [180 + RINGS[i][0] * 1.18 * Math.cos(a), MID + RINGS[i][0] * FLAT * Math.sin(a)];
const angle = (i, k) => (k / RINGS[i][1]) * Math.PI * 2 + i * .7;

// A person, drawn as a game piece.
function piece(x, y, r, color) {
  const h = r * .74, t = r * .42;
  return `<path d="M${x - r} ${y}V${y + t}A${r} ${h} 0 0 0 ${x + r} ${y + t}V${y}Z" fill="${INK}" stroke="${INK}" stroke-width="1.6"/><ellipse cx="${x}" cy="${y}" rx="${r}" ry="${h}" fill="${color}" stroke="${INK}" stroke-width="1.6"/><ellipse cx="${x}" cy="${y}" rx="${r * .58}" ry="${h * .58}" fill="none" stroke="${INK}" stroke-width=".9"/>`;
}

// One yellow piece for each person we asked: the near ring first, then the far one.
const ringOf = (asked) => (asked > RINGS[0][1] ? 1 : 0);
export function board(item, asked) {
  const step = ringOf(asked), counts = [Math.min(asked, RINGS[0][1]), Math.max(0, asked - RINGS[0][1])];
  const people = RINGS.flatMap(([, n], i) => Array.from({ length: n }, (_, k) => {
    const [x, y] = spot(i, angle(i, k)), depth = .8 + .3 * (y - 60) / 220;
    return ORDER[i].indexOf(k) < counts[i]
      ? [y, `<g class="${i === step ? 'asking' : ''}">${piece(x, y, 11 * depth, YELLOW)}</g>`]
      : [y, `<ellipse cx="${x}" cy="${y}" rx="${6 * depth}" ry="${4.4 * depth}" fill="none" stroke="${CREAM}" stroke-width="1.6" opacity="${i > step ? .35 : .6}"/>`];
  })).sort((a, b) => a[0] - b[0]).map(([, d]) => d).join('');
  return `<svg class="rings" viewBox="0 0 360 316" aria-hidden="true">${RINGS.map(([r], i) => `<ellipse cx="180" cy="${MID}" rx="${r * 1.18}" ry="${r * FLAT}" fill="none" stroke="${CREAM}" stroke-width="${i <= step ? 2 : 1.2}" opacity="${i <= step ? 1 : .5}" ${i === 0 ? '' : 'stroke-dasharray="3 6"'}/>`).join('')}
    ${people}<g class="behind"></g><ellipse cx="180" cy="${MID + 24}" rx="34" ry="9" fill="${INK}" opacity=".3"/><g class="mid"><g transform="translate(149 ${MID - 42}) scale(.64)">${DRAW[item]}</g></g><g class="before"></g></svg>`;
}

const START = [[300, 180, -1], [146, 112, -1]];                                               // [x, y, side]
const HOLD = { bx: 304, by: 196, tilt: 0, lean: 0, ly: -.3, sy: 1 };                          // the glass is up, for the walk
const LOOK = (side) => ({ bx: 270, by: 225, tilt: 80, lean: side * 16, ly: .5, sy: .94 });    // the glass is over the person
const BESIDE = 205;                                                                           // it stops this far from the person

// It walks along its visits and back again, until the scene ends. Returns a function that stops it.
export function search(el, asked) {
  const step = ringOf(asked), near = svgIn(el, 'before'), away = svgIn(el, 'behind'), [px, py, facing] = START[step], visits = WALK[step];
  const m = new Mascot(near, { size: .22, tool: 1, ax: 14, turn: facing, ...HOLD }), s = m.s;
  // Side -1: it stands to the right of the person and looks left. It looks in the direction that it walks.
  const sideOf = (from, to) => (spot(step, angle(step, to))[0] <= spot(step, angle(step, from))[0] ? -1 : 1);
  const nodes = [m.floor, m.back, m.slot, m.front], here = { a: angle(step, visits[0]), off: BESIDE, r: 0 };
  const stand = () => {
    const [x, y] = spot(step, here.a);
    s.ground = py + (y - py) * here.r + 5; s.size = .2 + .05 * (s.ground - 60) / 200; s.x = px + (x + here.off * s.size - px) * here.r;
    s.lx = s.turn; s.dir = s.turn < 0 ? -1 : 1; // the eyes and the feet always follow the body
    const home = s.ground < MID + 8 ? away : near;
    if (nodes[0].parentNode !== home) home.append(...nodes);
    m.render();
  };
  if (calm) { here.r = 1; Object.assign(s, LOOK(-1), { turn: -1 }); show(m, stand); return () => {}; }
  show(m, stand);
  if (!asked) return () => {};

  gsap.fromTo(el.querySelectorAll('.asking'), { scale: .5, transformOrigin: '50% 50%' }, { scale: 1.15, duration: .55, stagger: { each: .09, repeat: -1, yoyo: true }, ease: 'sine.inOut' });
  gsap.fromTo(svgIn(el, 'mid'), { rotation: -6, transformOrigin: '50% 50%' }, { rotation: 6, duration: .7, repeat: -1, yoyo: true, ease: 'sine.inOut' });

  // Only people who were asked get a visit.
  const people = visits.slice(0, step ? asked - RINGS[0][1] : asked), order = [...people, ...people.slice(1, -1).reverse()];
  let n = 0, trip;
  const visit = () => {
    const person = order[n % order.length], side = n ? sideOf(order[(n - 1) % order.length], person) : facing;
    n += 1;
    const go = .12, walk = SECONDS * .54 - .12;
    trip = gsap.timeline({ onComplete: people.length > 1 || n < 2 ? visit : undefined })
      .to(s, { turn: side, duration: .16, ease: 'sine.inOut' }, 0).to(s, { walk: 1, duration: .12 }, go).to(s, { phase: `+=${Math.PI * 3}`, duration: walk, ease: 'none' }, go)
      .to(here, { a: angle(step, person), off: -side * BESIDE, r: 1, duration: walk, ease: 'power1.inOut' }, go)
      .to(s, { walk: 0, duration: .12 }, SECONDS * .5).to(s, { ...LOOK(side), duration: .18, ease: 'back.out(2)' }, SECONDS * .54)
      .to(s, { ...HOLD, duration: .16 }, SECONDS * .86);
  };
  visit();
  return () => trip.kill();
}
