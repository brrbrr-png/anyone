// The scenes with backpacks: one that looks over the edge, one that waits, and two that hand something over.
import gsap from 'gsap';
import { Bag, BODY_SIDE, calm, idle, LID_SIDE, show } from './bag.js';
import { BLUE, CREAM, DRAW, GOLD, GREEN, NAVY, PINK, RED, RUST } from './drawings.js';

export const svgIn = (el, name) => el.querySelector(`.${name}`);
export const actor = (name, viewBox = '0 0 360 236') =>
  `<svg class="actor ${name}" viewBox="${viewBox}" preserveAspectRatio="xMidYMax meet" aria-hidden="true"></svg>`;

const one = (el, name, place) => {
  const bag = show(new Bag(svgIn(el, name), { x: 180, ...place }));
  idle(bag);
};
export const peek = (el) => one(el, 'peek-in', { ground: 312, size: 0.76 }); // the lower edge hides the other half
export const wait = (el) => one(el, 'waiting', { ground: 226, size: 0.6 });

// The home picture is the whole idea of the app: one student gives an item to another, and later it comes back.
const FRIEND = {
  [BLUE]: GOLD,
  [BODY_SIDE]: '#AF873C',
  [NAVY]: GREEN,
  [LID_SIDE]: '#2F5646',
  [GOLD]: CREAM,
  [RED]: BLUE,
  [RUST]: PINK,
  [PINK]: RUST,
};
const HANDED = ['calc', 'brolly', 'charger', 'coat'],
  SIZE = 0.58,
  TOP = 40,
  INSIDE = 236;
export function handover(el) {
  const svg = svgIn(el, 'handover'),
    ground = 231;
  const me = new Bag(svg, { x: 88, ground, size: SIZE, turn: 0.75 }),
    item = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  svg.append(item);
  const you = new Bag(svg, { x: 272, ground, size: SIZE, turn: -0.75 }, FRIEND);
  svg.append(item, me.front, you.front); // the item is behind both fronts
  const at = { side: 0, up: 0 }; // side: 0 is my bag and 1 is the other. up: 0 is in the bag and 1 is above it
  let n = 0;
  const put = () => {
    item.innerHTML = DRAW[HANDED[n]];
  };
  const update = () => {
    me.render();
    you.render();
    const [x1, low] = me.out(150, INSIDE),
      [x2] = you.out(150, INSIDE),
      arc = Math.sin(at.side * Math.PI) * 8;
    item.setAttribute(
      'transform',
      `translate(${x1 + (x2 - x1) * at.side} ${low + (TOP - arc - low) * at.up}) rotate(${(at.side - 0.5) * 16 * at.up}) scale(.6) translate(-50 -50)`,
    );
  };
  put();
  if (calm) {
    Object.assign(at, { side: 0.5, up: 1 });
    show(me, update);
    return;
  }
  show(me, update);
  const give = (from, to, side) =>
    gsap
      .timeline({ defaults: { ease: 'power2.inOut' } })
      .to([from, to], { flap: 1, duration: 0.5, stagger: 0.12 })
      .to(at, { up: 1, duration: 0.5, ease: 'power3.out' }, '-=.1')
      .to(at, { side, duration: 0.75 }, '-=.12')
      .to(at, { up: 0, duration: 0.42, ease: 'power2.in' }, '-=.1')
      .to(to, { sy: 0.96, sx: 1.02, duration: 0.1, yoyo: true, repeat: 1 })
      .to([to, from], { flap: 0, duration: 0.45, stagger: 0.1 }, '<');
  gsap
    .timeline({ repeat: -1, repeatDelay: 1.4, delay: 0.7 })
    .add(give(me.s, you.s, 1))
    .add(give(you.s, me.s, 0), '+=1.4')
    .add(() => {
      n = (n + 1) % HANDED.length;
      put();
    });
}
