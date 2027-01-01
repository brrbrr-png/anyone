// Someone said yes: the backpack opens, and the item comes out.
import gsap from 'gsap';
import { Bag, calm, show } from './bag.js';
import { BACK, DRAW, GOLD } from './drawings.js';
import { safe } from './route.js';

const GROUND = 516,
  FAR = 1500,
  LIGHT = '#EBC677',
  RAYS = 14;
// "name" and "item" are the words under the picture.
export function foundScene(name, item) {
  const rays = Array.from({ length: RAYS }, (_, i) => {
    const a = (i / RAYS) * Math.PI * 2,
      b = a + Math.PI / RAYS;
    return `M0 0L${FAR * Math.cos(a)} ${FAR * Math.sin(a)} ${FAR * Math.cos(b)} ${FAR * Math.sin(b)}Z`;
  }).join('');
  return `<div class="bagpage"><svg class="found" viewBox="0 0 400 760" aria-hidden="true">
    <circle class="flood" cx="200" cy="330" r="0" fill="${GOLD}"/><g class="rays" opacity="0"><path d="${rays}" fill="${LIGHT}"/></g><g class="stand"></g><g class="over"></g></svg>
    <div class="words" role="status"><h1>${safe(name)} has one!</h1><p>${safe(item)}</p></div></div>`;
}
export function playFound(el, item, then) {
  const q = (s) => el.querySelector(s),
    bag = new Bag(q('.stand'), { x: 200, ground: GROUND, size: 0.86, turn: 0, y: 760 }),
    { s } = bag;
  const i = { y: 400, size: 0.8, spin: 0, rot: 0, seen: 0, out: 0 };
  // The item is thick paper: you see the picture, then the edge, then the empty back.
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  node.innerHTML =
    [3, 2, 1].map((n) => `<g class="edge" data-n="${n}">${BACK[item]}</g>`).join('') +
    `<g class="face">${DRAW[item]}</g>`;
  const edges = [...node.querySelectorAll('.edge')],
    face = node.querySelector('.face');
  bag.front.before(node); // it starts in the bag
  const update = () => {
    bag.render();
    if (i.out && node.parentNode !== q('.over')) q('.over').append(node);
    const c = Math.cos(i.spin),
      wide = Math.max(Math.abs(c), 0.07) * i.size;
    node.setAttribute('visibility', i.seen ? 'visible' : 'hidden');
    node.setAttribute('transform', `translate(200 ${i.y}) rotate(${i.rot})`);
    edges.forEach((g) =>
      g.setAttribute(
        'transform',
        `translate(${Math.sin(i.spin) * g.dataset.n * 4 * i.size} 0) scale(${wide} ${i.size}) translate(-50 -50)`,
      ),
    );
    face.setAttribute('transform', `scale(${wide} ${i.size}) translate(-50 -50)`);
    face.style.visibility = c > 0 && i.seen ? 'visible' : 'hidden';
  };
  show(bag, update);
  gsap.set(q('.words'), { autoAlpha: 0 });
  const t = gsap.timeline({ onComplete: then }),
    hit = 1.3;
  // 1. It lands, and something moves in it.
  t.to(s, { y: 0, duration: 0.42, ease: 'power2.in' }, 0)
    .to(s, { sy: 0.88, sx: 1.07, duration: 0.08 }, 0.42)
    .to(s, { sy: 1, sx: 1, duration: 0.45, ease: 'power3.out' }, 0.5)
    .to(s, { lean: 3, duration: 0.07, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.82)
    .to(s, { flap: 0.14, duration: 0.1, yoyo: true, repeat: 3 }, 0.86)
    // 2. It opens, the page turns gold, and the item comes up.
    .set(i, { seen: 1 }, hit)
    .to(s, { flap: 1, duration: 0.18, ease: 'power2.in' }, hit)
    .to(s, { sy: 1.08, sx: 0.97, duration: 0.14, yoyo: true, repeat: 1, ease: 'power2.out' }, hit)
    .fromTo(
      q('.flood'),
      { attr: { r: 40 } },
      { attr: { r: FAR }, duration: 0.6, ease: 'power2.out', immediateRender: false },
      hit,
    )
    .to(q('.rays'), { opacity: 1, duration: 0.3 }, hit + 0.15)
    .fromTo(
      q('.rays'),
      { x: 200, y: 330, rotation: 0, svgOrigin: '0 0' },
      { rotation: 22, duration: 4.4, ease: 'none' },
      hit,
    )
    .to(i, { y: 168, size: 1.45, duration: 0.7, ease: 'power4.out' }, hit + 0.06)
    .to(i, { spin: Math.PI * 4, rot: 6, duration: 1.05, ease: 'power3.out' }, hit + 0.06)
    .set(i, { out: 1 }, hit + 0.3)
    .to(s, { flap: 0, duration: 0.34, ease: 'power2.inOut' }, hit + 0.5)
    .fromTo(
      q('.words'),
      { autoAlpha: 0, y: 18 },
      { autoAlpha: 1, y: 0, duration: 0.45, ease: 'power3.out' },
      hit + 0.42,
    )
    // 3. Time to read it.
    .to(i, { y: 160, duration: 0.9, yoyo: true, repeat: 1, ease: 'sine.inOut' }, hit + 1.2)
    .addLabel('show', hit + 1.15)
    .to({}, { duration: 0.5 }, hit + 3);
  if (calm) {
    t.pause('show');
    update();
    setTimeout(then, 2600);
  }
  return t;
}
