// The scenes that the mascot plays in: looking over the edge, handing something over, and being sad.
import gsap from 'gsap';
import { BLUE, CREAM, DRAW, GREEN, ORANGE, PINK, PURPLE, RED, YELLOW } from './drawings.js';
import { calm, idle, Mascot, show } from './mascot.js';

export const svgIn = (el, name) => el.querySelector(`.${name}`);

// A picture with one mascot. "peek" shows only the top half, behind the lower edge.
export const actor = (name, viewBox = '0 0 360 236', fit = 'xMidYMax meet', behind = '') => `<svg class="actor ${name}" viewBox="${viewBox}" preserveAspectRatio="${fit}" aria-hidden="true">${behind}</svg>`;
export function peek(el) { const m = show(new Mascot(svgIn(el, 'peek-in'), { x: 180, ground: 312, size: .72, ax: 40, ay: 226, bx: 260, by: 226 })); idle(m); return m; }
// The home picture is the whole idea of the app: one student gives an item to another, and later it comes back.
const FRIEND = { [BLUE]: YELLOW, '#2D85A6': '#C38D2E', [PURPLE]: GREEN, '#554274': '#1F7A45', [YELLOW]: CREAM, [RED]: BLUE, [ORANGE]: PINK, [PINK]: ORANGE };
const HANDED = ['calc', 'brolly', 'charger', 'football'];
export function handover(el) {
  const svg = svgIn(el, 'handover'), y = 222, size = .5;
  const me = new Mascot(svg, { x: 82, ground: y, size, turn: .8, lx: .8, bx: 330, by: 196, ax: 4, ay: 280 });
  const item = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  svg.append(item);
  const you = new Mascot(svg, { x: 278, ground: y, size, turn: -.8, lx: -.8, ax: -30, ay: 196, bx: 296, by: 280 }, FRIEND);
  svg.append(item, me.front, you.front);
  const at = { side: .5, wide: 1, up: 0 }, a = me.s, b = you.s;
  let n = 0;
  const put = () => { item.innerHTML = DRAW[HANDED[n]]; };
  const update = () => {
    me.render(); you.render();
    const [x1, y1] = me.out(a.bx, a.by), [x2, y2] = you.out(b.ax, b.ay), x = x1 + (x2 - x1) * at.side, h = y1 + (y2 - y1) * at.side;
    item.setAttribute('transform', `translate(${x} ${h - 28 - at.up}) rotate(${(at.side - .5) * 14}) scale(${.84 * at.wide} .84) translate(-50 -50)`);
  };
  put();
  if (calm) { b.eye = 'happy'; b.open = .5; show(me, update); return; }
  Object.assign(a, { bx: 290, by: 214 }); Object.assign(b, { ax: 0, ay: 236 }); at.side = 0;
  show(me, update);
  const give = (from, to, fx, fy, tx, ty, out, inn, side, t) => gsap.timeline()
    .to(from, { [fx]: out, [fy]: 196, lean: side ? 4 : -4, duration: .4, ease: 'power2.inOut' })
    .to(to, { [tx]: inn, [ty]: 196, lean: side ? -4 : 4, duration: .36, ease: 'back.out(1.6)' }, '-=.2')
    .to(at, { side, duration: .4, ease: 'power2.inOut' }, '+=.12')
    .to(from, { [fx]: side ? 290 : 10, [fy]: 250, lean: 0, eye: 'happy', duration: .35 }, '-=.05')
    .to(to, { [tx]: side ? 6 : 294, [ty]: 204, lean: 0, open: .7, duration: .4, ease: 'back.out(1.6)' }, '<')
    .to(to, { y: 26, sy: 1.05, duration: .2, yoyo: true, repeat: 3, ease: 'power2.out' }, '<.1')
    .set([a, b], { eye: 'open' }, '+=1.2').to(to, { open: 0, duration: .2 }, '<');
  const life = (s, wait) => gsap.timeline({ repeat: -1, repeatDelay: wait }).to(s, { blink: .08, duration: .07 }).to(s, { blink: 1, duration: .1 });
  life(a, 2.3); life(b, 3.1);
  gsap.timeline({ repeat: -1, repeatDelay: .5, delay: .6 }).add(give(a, b, 'bx', 'by', 'ax', 'ay', 336, -36, 1))
    .add(give(b, a, 'ax', 'ay', 'bx', 'by', -36, 336, 0), '+=.5')
    .to(at, { wide: .04, duration: .14, ease: 'power2.in' }, '+=.3').add(() => { n = (n + 1) % HANDED.length; put(); }).to(at, { wide: 1, duration: .3, ease: 'back.out(2)' });
}
export function sad(el) {
  const m = show(new Mascot(svgIn(el, 'sad'), { x: 180, ground: 218, size: .54, mouth: -1, ly: .9, turn: 0, ax: -30, ay: 190, bx: 330, by: 190 }));
  if (calm) return m;
  gsap.timeline({ repeat: -1, repeatDelay: 1.2 }).to(m.s, { ay: 172, by: 172, sy: 1.04, duration: .3, ease: 'back.out(2)' }).to(m.s, { ay: 262, by: 262, ax: 16, bx: 284, sy: .92, sx: 1.04, drop: 6, duration: .7, ease: 'power2.inOut' }, '+=.7').to(m.s, { turn: .5, lx: .6, duration: .5 }).to(m.s, { turn: -.5, lx: -.6, duration: .8 }, '+=.3').to(m.s, { turn: 0, lx: 0, ay: 190, by: 190, ax: -30, bx: 330, sy: 1, sx: 1, drop: 0, duration: .4 }, '+=.3');
  return m;
}
