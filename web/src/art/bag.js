// The backpack that stands for a student. It opens, and things go in and come out.
import gsap from 'gsap';
import { BLUE, box, CREAM, GOLD, INK, NAVY, PINK, RED, RUST, thick } from './drawings.js';

// True when the person asked their phone for less motion. Then every scene is a still picture.
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
gsap.ticker.lagSmoothing(0); // a slow phone skips frames, but the animation still ends on time

// Its own space is 300 wide, and it stands on y = 330. Change the numbers in "bag.s", and render() draws the new pose.
const GROUND = 330;
const BODY = 'M44 278V124Q44 58 150 58T256 124V278Q256 320 214 320H86Q44 320 44 278Z';
const FRONT = 'M44 134Q150 160 256 134V278Q256 320 214 320H86Q44 320 44 278Z';
const FLAP = 'M42 124Q42 58 150 58T258 124V156Q258 182 232 182H68Q42 182 42 156Z';
const DOME = 'M52 106Q52 16 150 16T248 106Z',
  HANDLE = 'M118 64V42a32 32 0 0 1 64 0V64';
export const BODY_SIDE = '#456F8C',
  LID_SIDE = '#223350';
// x, ground, size: where it stands. y: how high it jumps. turn: -1 to 1. flap: 0 is closed and 1 is open.
const REST = { x: 0, y: 0, ground: 0, size: 1, turn: 0.3, lean: 0, sx: 1, sy: 1, flap: 0 };

export class Bag {
  constructor(parent, start = {}, tint = {}) {
    // "tint" changes colours, for a friend: { [BLUE]: GOLD }
    this.s = { ...REST, ...start };
    const outline = (
      color,
      width,
      move = 0,
    ) => `<g transform="translate(${move} ${move})" fill="${color}" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"><g data-t="body">
      <g data-b="1"><path d="${BODY}"/></g><g data-b="0"><path d="${BODY}"/><path d="${HANDLE}" fill="none" style="stroke-width:${width + 14}px"/><g data-t="dome"><path d="${DOME}"/></g></g></g></g>`;
    const make = (html) => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.innerHTML = html.replace(/#[0-9A-F]{6}/gi, (c) => tint[c] || c);
      parent.append(g);
      return g;
    };
    const art = `class="art" stroke="${INK}" stroke-linejoin="round" stroke-linecap="round" fill="none"`;
    const deep = (d, fill, inner = '') =>
      [1, 0.75, 0.5, 0.25]
        .map(
          (n) =>
            `<g data-b="${n}">${inner}<path d="${d}" fill="${fill}" ${n === 1 ? '' : 'stroke="none"'}/>${inner && '</g>'}</g>`,
        )
        .join(''); // the side

    this.floor = make(`<ellipse cx="156" cy="${GROUND}" rx="118" ry="11" fill="${INK}" opacity=".3"/>`);
    // An item goes between "back" and "front", so it looks like it is in the bag.
    this.back = make(`${outline(INK, 24.5, 8)}${outline(INK, 24.5)}${outline(CREAM, 20)}
      <g ${art}><g data-t="body"><g data-b="0">${thick(HANDLE, INK, 23)}${thick(HANDLE, RUST, 19)}</g>${deep(BODY, BODY_SIDE)}
          <g data-b=".5"><g data-t="dome"><path d="${DOME}" fill="${NAVY}"/><path d="M68 96Q72 34 150 34T232 96"/></g></g>
          <g data-b="0"><path d="M44 152V122Q44 60 150 60T256 122V152Z" fill="${RUST}"/><path d="M58 152V124Q58 78 150 78T242 124V152Z" fill="${INK}"/></g></g></g>`);
    this.front = make(`<g ${art}><g data-t="body">${deep(FLAP, LID_SIDE, '<g data-t="lid">')}
        <g data-b="0"><path d="${FRONT}" fill="${BLUE}"/><path d="M57 200V278Q57 306 88 308"/>
          <g data-t="pocket"><path d="M84 230H216V278Q216 298 196 298H104Q84 298 84 278Z" fill="${PINK}"/>${thick('M98 247Q150 256 204 247', INK, 9)}${thick('M98 247Q150 256 204 247', GOLD, 5.5)}<rect x="197" y="243" width="11" height="26" rx="5" fill="${RED}"/></g>
          <g data-t="lid"><path d="${FLAP}" fill="${NAVY}"/>${box(42, 126, 216, 9, 0, GOLD)}${box(42, 135, 216, 9, 0, RED)}${box(42, 144, 216, 9, 0, PINK)}<path class="k" d="M62 104C70 88 86 79 104 75M70 112C76 102 84 95 94 91" stroke="${CREAM}" stroke-width="3.500"/>${box(131, 164, 38, 30, 7, GOLD)}${box(141, 173, 18, 12, 3, CREAM)}</g></g></g></g>`);

    this.parts = {};
    this.planes = [];
    for (const root of [this.back, this.front])
      root.querySelectorAll('[data-t],[data-b]').forEach((el) => {
        if (el.dataset.b !== undefined) this.planes.push([el, +el.dataset.b]);
        if (el.dataset.t) (this.parts[el.dataset.t] ||= []).push(el);
      });
    this.render();
  }

  set(name, attr, value) {
    this.parts[name].forEach((el) => el.setAttribute(attr, value));
  }

  // A point of the bag, in the picture that holds it.
  out(x, y) {
    const { s } = this;
    return [s.x + (x - 150) * s.sx * s.size, s.ground + ((y - 320) * s.sy + 320 - s.y - GROUND) * s.size];
  }

  render() {
    const { s } = this,
      root = `translate(${s.x} ${s.ground}) scale(${s.size}) translate(-150 ${-GROUND})`,
      high = Math.max(0.35, 1 - s.y / 360);
    this.back.setAttribute('transform', root);
    this.front.setAttribute('transform', root);
    this.floor.setAttribute(
      'transform',
      `translate(${s.x} ${s.ground}) scale(${s.size * high}) translate(-150 ${-GROUND})`,
    );
    this.set(
      'body',
      'transform',
      `translate(150 ${320 - s.y}) rotate(${s.lean}) scale(${s.sx} ${s.sy}) translate(-150 -320)`,
    );
    const k = 1 - 0.2 * Math.abs(s.turn);
    this.planes.forEach(([el, n]) =>
      el.setAttribute(
        'transform',
        `translate(${150 + s.turn * 12 - s.turn * 40 * n} ${-Math.abs(s.turn) * 5 * n}) scale(${k} 1) translate(-150 0)`,
      ),
    );
    this.set('pocket', 'transform', `translate(${s.turn * 11} 0)`);
    // The lid turns on its hinge: first it becomes thin at the front, then it stands up at the back.
    const lid = Math.cos(Math.PI * s.flap);
    this.set('lid', 'transform', `translate(0 66) scale(1 ${Math.max(lid, 0.001)}) translate(0 -66)`);
    this.set('lid', 'visibility', lid > 0 ? 'visible' : 'hidden');
    this.set('dome', 'transform', `translate(0 106) scale(1 ${Math.max(-lid, 0.001)}) translate(0 -106)`);
    this.set('dome', 'visibility', lid < 0 ? 'visible' : 'hidden');
  }
}

// Every bag on the page is drawn again on each frame. Scene.jsx removes them again.
export const LIVE = [];
gsap.ticker.add(() => LIVE.forEach((bag) => bag.update()));
export function show(bag, update = () => bag.render()) {
  bag.update = update;
  LIVE.push(bag);
  update();
  return bag;
}

// It turns a little from time to time, so the picture is not completely still.
export function idle({ s }) {
  if (!calm)
    gsap
      .timeline({ repeat: -1, repeatDelay: 3.2, delay: 1.6 })
      .to(s, { turn: -0.35, duration: 0.9, ease: 'power3.inOut' })
      .to(s, { turn: 0.3, duration: 0.9, ease: 'power3.inOut' }, '+=3.2');
}
