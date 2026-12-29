// Someone said yes: the backpack bursts open and catches the item.
import gsap from 'gsap';
import { BACK, BLUE, CREAM, DRAW, GREEN, INK, PINK, PURPLE, RED, thick, YELLOW } from './drawings.js';
import { calm, Mascot, show } from './mascot.js';
import { safe } from './route.js';

const GROUND = 520, FAR = 1500;
const STAR = 'M0 -12L3.500 -4 12 -3.500 5.500 2 7.500 11 0 6 -7.500 11 -5.500 2 -12 -3.500 -3.500 -4Z';
// "name" and "item" are the words under the picture.
export function foundScene(name, item) {
  const bits = Array.from({ length: 26 }, (_, i) => { const c = [RED, PINK, BLUE, GREEN, PURPLE, CREAM][i % 6]; return `<g class="bit">${[`<path d="${STAR}" fill="${c}"/>`, `<circle r="7" fill="${c}"/><circle r="3.500" fill="none"/>`, `<path d="M-9 6L0 -9 9 6Z" fill="${c}"/>`, `<rect x="-10" y="-4" width="20" height="8" rx="4" fill="${c}"/>`][i % 4]}</g>`; }).join('');
  const rays = Array.from({ length: 14 }, (_, i) => { const a = i / 14 * Math.PI * 2, b = a + Math.PI / 14; return `M0 0L${FAR * Math.cos(a)} ${FAR * Math.sin(a)} ${FAR * Math.cos(b)} ${FAR * Math.sin(b)}Z`; }).join('');
  return `<div class="bagpage"><svg class="found" viewBox="0 0 400 760" aria-hidden="true"><g class="cam">
    <circle class="flood" cx="200" cy="330" r="0" fill="${YELLOW}" stroke="${INK}" stroke-width="10"/><g class="rays" opacity="0"><path d="${rays}" fill="#FACE72"/></g>
    <g class="lines" opacity="0">${Array.from({ length: 12 }, (_, i) => `<path d="M0 -150V-240" transform="translate(200 340) rotate(${i * 30 + 12})" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`).join('')}</g>
    <g class="dust" fill="${CREAM}" stroke="${INK}" stroke-width="2"><circle r="13"/><circle r="9"/><circle r="6"/></g><g class="stand"></g><g class="over"></g><g class="bits" stroke="${INK}" stroke-width="1.500" stroke-linejoin="round" visibility="hidden">${bits}</g></g></svg>
    <div class="words" role="status"><h1>${safe(name)} has one!</h1><p>${safe(item)}</p></div></div>`;
}
export function playFound(el, item, then) {
  const q = (s) => el.querySelector(s), m = new Mascot(q('.stand'), { x: -190, ground: GROUND, size: .74, turn: 1, dir: 1, walk: 1, lx: 1 }), s = m.s;
  const i = { x: 200, y: 380, size: .5, spin: 0, rot: 0, held: 0, out: 0, seen: 0 }, b = { t: 0 }, d = { t: 1, x: 0 }, rnd = (n) => { const v = Math.sin(n * 91.7) * 1e4; return v - Math.floor(v); };
  // The item is thick paper: you see the picture, then the edge, then the empty back.
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  node.innerHTML = [3, 2, 1].map((n) => `<g class="edge" data-n="${n}">${BACK[item]}</g>`).join('') + `<g class="face">${DRAW[item]}</g>`;
  const edges = [...node.querySelectorAll('.edge')], face = node.querySelector('.face');
  const bits = [...el.querySelectorAll('.bit')], puffs = [...el.querySelectorAll('.dust circle')];
  const update = () => {
    m.render();
    const home = i.out ? q('.over') : q('.stand');
    if (node.parentNode !== home || (!i.out && node.nextSibling !== m.front)) i.out ? home.append(node) : home.insertBefore(node, m.front);
    const [hx, hy] = m.out(150, -34), x = i.x + (hx - i.x) * i.held, y = i.y + (hy - i.y) * i.held, c = Math.cos(i.spin), wide = Math.max(Math.abs(c), .07) * i.size;
    node.setAttribute('visibility', i.seen ? 'visible' : 'hidden');
    node.setAttribute('transform', `translate(${x} ${y}) rotate(${i.rot + m.leanNow * i.held})`);
    edges.forEach((g) => g.setAttribute('transform', `translate(${Math.sin(i.spin) * g.dataset.n * 4 * i.size} 0) scale(${wide} ${i.size}) translate(-50 -50)`));
    face.setAttribute('transform', `scale(${wide} ${i.size}) translate(-50 -50)`); face.style.visibility = c > 0 && i.seen ? 'visible' : 'hidden';
    bits.forEach((g, n) => { const a = -Math.PI / 2 + (rnd(n) - .5) * 2.7, v = 330 + rnd(n + 50) * 480, t = b.t; g.setAttribute('transform', `translate(${200 + Math.cos(a) * v * t} ${310 + Math.sin(a) * v * t + 520 * t * t}) rotate(${(rnd(n + 9) - .5) * 1100 * t}) scale(${1 + rnd(n + 3) * 1.1})`); });
    puffs.forEach((g, n) => { g.setAttribute('transform', `translate(${d.x - 30 + n * 26 - d.t * 60} ${GROUND - 8 - d.t * (20 + n * 14)}) scale(${1.4 * (1 - d.t)})`); });
  };
  show(m, update);
  gsap.set(q('.words'), { autoAlpha: 0 });
  const t = gsap.timeline({ onComplete: then }), cam = q('.cam'), hit = 2.12, grab = hit + 1.3;
  // 1. Runs in and stops hard.
  t.to(s, { phase: Math.PI * 6, duration: .85, ease: 'none' }, 0).to(s, { x: 190, duration: .85, ease: 'power1.out' }, 0)
    .to(s, { walk: 0, duration: .1 }, .8).to(s, { lean: -20, x: 208, fl: -14, duration: .16, ease: 'power2.out' }, .8).set(d, { x: 230 }, .8).fromTo(d, { t: 0 }, { t: 1, duration: .5, ease: 'power2.out' }, .8)
    .to(s, { lean: 0, x: 200, fl: 0, turn: .2, lx: 0, duration: .3, ease: 'back.out(2.500)' }, .98)
  // 2. Something moves inside. It looks down and holds its belly.
    .to(s, { ax: 96, ay: 268, bx: 204, by: 268, ly: 1, wide: 1.25, mouth: 0, turn: 0, duration: .16 }, 1.24)
    .to(s, { sx: 1.13, sy: .93, lean: 6, duration: .08, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 1.34).to(s, { flap: .16, duration: .08, yoyo: true, repeat: 3 }, 1.4)
  // 3. Crouches: this is the build-up.
    .to(s, { sy: .62, sx: 1.3, lean: 0, drop: 28, eye: 'tight', mouth: -.7, ax: -6, ay: 306, bx: 306, by: 306, duration: .16, ease: 'power3.out' }, 1.82).set(s, { eye: 'tight' }, 1.82).to(s, { x: 205, duration: .025, yoyo: true, repeat: 5 }, 1.97)
  // 4. The burst.
    .set(s, { eye: 'open', ly: -1 }, hit).set(i, { seen: 1 }, hit).set(q('.bits'), { attr: { visibility: 'visible' } }, hit)
    .to(s, { sy: 1.38, sx: .76, y: 120, drop: 0, open: 1, mouth: 1, wide: 1.35, ax: -26, ay: 70, bx: 326, by: 70, duration: .15, ease: 'power4.out' }, hit).to(s, { flap: 1.08, duration: .1, ease: 'power2.in' }, hit).to(s, { flap: .94, duration: .1, yoyo: true, repeat: 3 }, hit + .1)
    .fromTo(q('.flood'), { attr: { r: 40 } }, { attr: { r: FAR }, duration: .5, ease: 'power2.out', immediateRender: false }, hit).to(q('.rays'), { opacity: 1, duration: .2 }, hit + .12).fromTo(q('.rays'), { x: 200, y: 330, rotation: 0, svgOrigin: '0 0' }, { rotation: 40, duration: 5, ease: 'none' }, hit)
    .fromTo(q('.lines'), { opacity: 1, scale: .5, svgOrigin: '200 340' }, { scale: 1.7, opacity: 0, duration: .32, ease: 'power3.out', immediateRender: false }, hit)
    .fromTo(cam, { x: -9, y: 12 }, { x: 0, y: 0, duration: .55, ease: 'elastic.out(1.500,.16)', immediateRender: false }, hit).fromTo(b, { t: 0 }, { t: 2.6, duration: 2.6, ease: 'power1.out' }, hit)
  // 5. The item flies at the screen and turns. The mascot falls, lands, and looks up.
    .to(i, { y: 96, size: .95, duration: .19, ease: 'power2.out' }, hit).set(i, { out: 1 }, hit + .19).to(i, { y: 215, size: 2.7, duration: .38, ease: 'power3.out' }, hit + .19).to(i, { spin: Math.PI * 4, duration: .72, ease: 'power2.out' }, hit).to(i, { rot: -12, duration: .7 }, hit)
    .to(s, { y: 0, duration: .24, ease: 'power2.in' }, hit + .22).to(s, { sy: .74, sx: 1.2, drop: 16, duration: .08 }, hit + .46).to(s, { sy: 1, sx: 1, drop: 0, open: .35, duration: .4, ease: 'elastic.out(1.200,.4)' }, hit + .54)
    .to(s, { ax: 82, ay: 8, bx: 218, by: 8, wide: 1.15, duration: .2, ease: 'back.out(2)' }, hit + .86).to(s, { x: 192, duration: .07, yoyo: true, repeat: 3 }, hit + .8)
    .to(i, { y: 196, size: 1.36, rot: 8, spin: Math.PI * 6, duration: .4, ease: 'power2.in' }, hit + .9)
  // 6. Catches it. The weight pushes it down, and then it shows the item to you.
    .set(i, { held: 1, spin: 0 }, grab).set(s, { eye: 'happy', wide: 1 }, grab).to(s, { flap: 0, duration: .12 }, grab - .06)
    .to(s, { sy: .7, sx: 1.22, drop: 22, open: 1, duration: .09, ease: 'power2.out' }, grab).fromTo(cam, { y: 9 }, { y: 0, duration: .4, ease: 'elastic.out(1.300,.2)', immediateRender: false }, grab)
    .to(s, { sy: 1.1, sx: .95, drop: 0, y: 26, open: .8, duration: .2, ease: 'power3.out' }, grab + .1).to(s, { y: 0, duration: .16, ease: 'power2.in' }, grab + .3).to(s, { sy: 1, sx: 1, duration: .5, ease: 'elastic.out(1.300,.35)' }, grab + .46)
    .fromTo(q('.words'), { autoAlpha: 0, scale: 1.7, rotation: -4 }, { autoAlpha: 1, scale: 1, rotation: 0, duration: .28, ease: 'back.out(1.800)' }, grab + .02)
    .to(s, { turn: .55, lean: 5, duration: .3, ease: 'power2.inOut' }, grab + .66).to(s, { turn: -.55, lean: -5, duration: .42, ease: 'power2.inOut' }, grab + 1.02).to(s, { turn: .3, lean: 0, duration: .34, ease: 'power2.inOut' }, grab + 1.5)
  // 7. Takes it to the bus.
    .to(s, { lean: -10, sy: .9, duration: .18 }, grab + 2.1).to(s, { turn: 1, walk: 1, lean: 6, sy: 1, duration: .12 }, grab + 2.28).to(s, { phase: `+=${Math.PI * 5}`, duration: .6, ease: 'none' }, grab + 2.28).to(s, { x: 1100, duration: .62, ease: 'power2.in' }, grab + 2.28);
  t.addLabel('show', grab + 1.9);
  if (calm) { t.pause('show'); update(); setTimeout(then, 2600); }
  return t;
}
