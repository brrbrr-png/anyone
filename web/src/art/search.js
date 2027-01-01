// Waiting for a yes. The rings lie on the ground, and a magnifying glass goes from person to person.
import gsap from 'gsap';
import { calm } from './bag.js';
import { CREAM, dot, DRAW, GOLD, INK, RED, thick } from './drawings.js';
import { svgIn } from './scenes.js';

const FLAT = 0.74,
  MID = 170;
const RINGS = [
  [84, 5],
  [138, 20],
]; // [size, places for people]
// Who it visits on each ring. Those places fill first, so it never looks at an empty one.
const WALK = [
  [1, 2, 3],
  [16, 20, 23],
];
const ORDER = RINGS.map(([, n], i) => {
  const first = WALK[i].map((k) => k % n);
  return [...first, ...Array.from({ length: n }, (_, k) => k).filter((k) => !first.includes(k))];
});

const spot = (i, a) => [180 + RINGS[i][0] * 1.18 * Math.cos(a), MID + RINGS[i][0] * FLAT * Math.sin(a)];
const angle = (i, k) => (k / RINGS[i][1]) * Math.PI * 2 + i * 0.7;

// A person, drawn as a game piece.
function piece(x, y, r) {
  const h = r * 0.74,
    t = r * 0.42;
  return `<path d="M${x - r} ${y}V${y + t}A${r} ${h} 0 0 0 ${x + r} ${y + t}V${y}Z" fill="${INK}" stroke="${INK}" stroke-width="1.6"/><ellipse cx="${x}" cy="${y}" rx="${r}" ry="${h}" fill="${GOLD}" stroke="${INK}" stroke-width="1.6"/><ellipse cx="${x}" cy="${y}" rx="${r * 0.58}" ry="${h * 0.58}" fill="none" stroke="${INK}" stroke-width=".9"/>`;
}
const GLASS = `<ellipse class="under" cx="6" cy="25" rx="20" ry="4.500" fill="${INK}" opacity=".35"/><g class="lens">${thick('M11 11L23 25', INK, 9)}${thick('M11 11L23 25', RED, 5.5)}${dot(0, 0, 17, INK)}${dot(0, 0, 14.5, GOLD)}${dot(0, 0, 10.5, INK)}${dot(0, 0, 9.3, '#D8E9F2')}${thick('M-5 -2q1 -4 5 -4.500', '#fff', 2)}</g>`;

// One gold piece for each person we asked: the near ring first, then the far one.
const ringOf = (asked) => (asked > RINGS[0][1] ? 1 : 0);
export function board(item, asked) {
  const step = ringOf(asked),
    counts = [Math.min(asked, RINGS[0][1]), Math.max(0, asked - RINGS[0][1])];
  const people = RINGS.flatMap(([, n], i) =>
    Array.from({ length: n }, (_, k) => {
      const [x, y] = spot(i, angle(i, k)),
        depth = 0.8 + (0.3 * (y - 60)) / 220;
      return ORDER[i].indexOf(k) < counts[i]
        ? [y, `<g class="${i === step ? 'asking' : ''}">${piece(x, y, 11 * depth)}</g>`]
        : [
            y,
            `<ellipse cx="${x}" cy="${y}" rx="${6 * depth}" ry="${4.4 * depth}" fill="none" stroke="${CREAM}" stroke-width="1.6" opacity="${i > step ? 0.35 : 0.6}"/>`,
          ];
    }),
  )
    .sort((a, b) => a[0] - b[0])
    .map(([, d]) => d)
    .join('');
  return `<svg class="rings" viewBox="0 0 360 316" aria-hidden="true">${RINGS.map(([r], i) => `<ellipse cx="180" cy="${MID}" rx="${r * 1.18}" ry="${r * FLAT}" fill="none" stroke="${CREAM}" stroke-width="${i <= step ? 2 : 1.2}" opacity="${i <= step ? 1 : 0.5}" ${i === 0 ? '' : 'stroke-dasharray="3 6"'}/>`).join('')}
    ${people}<ellipse cx="180" cy="${MID + 24}" rx="34" ry="9" fill="${INK}" opacity=".3"/><g transform="translate(149 ${MID - 42}) scale(.64)">${DRAW[item]}</g><g class="glass" visibility="${asked ? 'visible' : 'hidden'}">${GLASS}</g></svg>`;
}

// It goes along its visits and back again, until the scene ends. Returns a function that stops it.
export function search(el, asked) {
  const step = ringOf(asked),
    glass = svgIn(el, 'glass'),
    here = { a: angle(step, WALK[step][0]) };
  const put = () => {
    const [x, y] = spot(step, here.a);
    glass.setAttribute('transform', `translate(${x - 1} ${y - 9})`);
  };
  put();
  if (calm || !asked) return () => {};
  gsap.fromTo(
    el.querySelectorAll('.asking'),
    { scale: 0.9, transformOrigin: '50% 50%' },
    { scale: 1.1, duration: 0.9, stagger: { each: 0.18, repeat: -1, yoyo: true }, ease: 'sine.inOut' },
  );
  // Only people who were asked get a visit.
  const visits = WALK[step].slice(0, step ? asked - RINGS[0][1] : asked),
    order = [...visits, ...visits.slice(1, -1).reverse()],
    lens = svgIn(el, 'lens');
  const trip = gsap.timeline({ repeat: -1, onUpdate: put });
  [...order.slice(1), order[0]].forEach((person) => {
    trip
      .to(lens, { y: 5, rotation: -8, svgOrigin: '0 0', duration: 0.3, ease: 'power2.out' }, '+=.35')
      .to(lens, { y: 0, rotation: 0, duration: 0.3, ease: 'power2.inOut' }, '+=.45');
    if (order.length > 1) trip.to(here, { a: angle(step, person), duration: 0.95, ease: 'power2.inOut' }, '-=.1');
  });
  return () => trip.kill();
}
