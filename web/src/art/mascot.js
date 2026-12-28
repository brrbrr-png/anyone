import gsap from 'gsap';
import { BLUE, box, CREAM, dot, INK, ORANGE, PINK, PURPLE, RED, thick, YELLOW } from './drawings.js';

// True when the person asked their phone for less motion. Then every scene is a still picture.
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
gsap.ticker.lagSmoothing(0); // a slow phone skips frames, but the animation still ends on time

// The backpack mascot. It is a puppet: change the numbers in "m.s", and render() draws the new pose.
// Its own space is 300 wide. The body stands on y = 320 and the feet stand on y = 382.
const BODY = 'M44 278V124Q44 58 150 58T256 124V278Q256 320 214 320H86Q44 320 44 278Z';
const FRONT = 'M44 134Q150 160 256 134V278Q256 320 214 320H86Q44 320 44 278Z';
const FLAP = 'M42 124Q42 58 150 58T258 124V156Q258 182 232 182H68Q42 182 42 156Z';
const DOME = 'M52 106Q52 16 150 16T248 106Z', HANDLE = 'M118 64V42a32 32 0 0 1 64 0V64';
const SHOE = 'M-20 0V-12Q-19 -25 -6 -25Q6 -24 13 -14Q31 -13 33 0Z';
const REST = { x: 0, y: 0, size: 1, turn: .3, lean: 0, sx: 1, sy: 1, drop: 0, flap: 0, eye: 'open', wide: 1, blink: 1, lx: .1, ly: 0, mouth: 1, open: 0,
  ax: 14, ay: 286, bx: 286, by: 286, fl: 0, fr: 0, walk: 0, phase: 0, dir: 0, tool: 0, tilt: 0 };

export class Mascot {
  constructor(parent, start = {}, tint = {}) {  // "tint" changes colours, for a friend: { [BLUE]: YELLOW }
    this.s = { ...REST, ...start };
    const limb = (n) => `<path data-p="${n}"/>`;
    const outline = (cls, color, extra, move) => `<g transform="translate(${move} ${move})" fill="${color}" stroke="${color}" stroke-width="${extra}" stroke-linejoin="round" stroke-linecap="round">
      ${['legL', 'legR', 'armL', 'armR'].map((n) => `<path data-p="${n}" fill="none" style="stroke-width:${extra + 18}px"/>`).join('')}
      <g data-t="body"><g data-b="1"><path d="${BODY}"/></g><g data-b="0"><path d="${BODY}"/><path d="${HANDLE}" fill="none" style="stroke-width:${extra + 14}px"/><g data-t="dome"><path d="${DOME}"/></g></g></g>
      ${['footL', 'footR'].map((n) => `<path data-t="${n}" d="${SHOE}"/>`).join('')}${['handL', 'handR'].map((n) => `<circle data-t="${n}" r="17"/>`).join('')}</g>`;
    const hose = (n) => `<path data-p="${n}" class="k" stroke="${INK}" stroke-width="21" fill="none"/><path data-p="${n}" class="k" stroke="${ORANGE}" stroke-width="17" fill="none"/><path data-p="${n}" stroke="${INK}" stroke-dasharray="7 7" fill="none"/>`;
    const glove = (n) => `<g data-t="${n}"><g data-t="tool:${n}">${thick('M8 -8L30 -34', INK, 13)}${thick('M8 -8L30 -34', RED, 8)}${dot(50, -58, 34, INK)}${dot(50, -58, 28, YELLOW)}${dot(50, -58, 21, '#D8F3FA')}${thick('M38 -62q3 -9 12 -11', '#fff', 4)}</g>${dot(0, 0, 17, CREAM)}<path d="M-6 -15V-4M4 -16V-5"/></g>`;
    const shoe = (n) => `<g data-t="${n}"><path d="${SHOE}" fill="${RED}"/><path d="M-20 -5H33V2H-20Z" fill="${CREAM}"/><path d="M-1 -23L-5 -13M7 -20L2 -10"/></g>`;
    const eye = (x) => `<g data-t="eye${x}"><circle r="17" fill="${CREAM}"/><g data-t="pupil${x}"><circle r="9" fill="${INK}"/><circle cx="3" cy="-3.500" r="2.800" fill="${CREAM}"/></g></g>`;
    const make = (html) => { const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.innerHTML = html.replace(/#[0-9A-F]{6}/gi, (c) => tint[c] || c); parent.append(g); return g; };
    const art = `class="art" stroke="${INK}" stroke-linejoin="round" stroke-linecap="round" fill="none"`;

    this.floor = make(`<ellipse cx="150" cy="384" rx="112" ry="15" fill="${INK}" opacity=".28"/>`);
    this.back = make(`${outline('', INK, 24.5, 8)}${outline('', INK, 24.5, 0)}${outline('', CREAM, 20, 0)}
      <g ${art}>${hose('legL')}${hose('legR')}${shoe('footL')}${shoe('footR')}
        <g data-t="body"><g data-b="0">${thick(HANDLE, INK, 15)}${thick(HANDLE, ORANGE, 11)}</g>
          ${[1, .75, .5, .25].map((n) => `<g data-b="${n}"><path d="${BODY}" fill="#2D85A6" ${n === 1 ? '' : 'stroke="none"'}/></g>`).join('')}
          <g data-b=".5"><g data-t="dome"><path d="${DOME}" fill="${PURPLE}"/><path d="M68 96Q72 34 150 34T232 96"/></g></g>
          <g data-b="0"><path d="M44 152V122Q44 60 150 60T256 122V152Z" fill="${ORANGE}"/><path d="M58 152V124Q58 78 150 78T242 124V152Z" fill="${INK}"/></g></g></g>`);
    this.slot = make('');
    this.front = make(`<g ${art}><g data-t="body">
        ${[1, .75, .5, .25].map((n) => `<g data-b="${n}"><g data-t="lid"><path d="${FLAP}" fill="#554274" ${n === 1 ? '' : 'stroke="none"'}/></g></g>`).join('')}
        <g data-b="0"><path d="${FRONT}" fill="${BLUE}"/><path d="M57 200V278Q57 306 88 308"/>
          <g data-t="face"><circle cx="76" cy="226" r="8" fill="${PINK}"/><circle cx="224" cy="226" r="8" fill="${PINK}"/>
            <g data-e="open">${eye(118)}${eye(182)}</g>
            <g data-e="tight">${thick('M104 194L128 207 104 220M196 194L172 207 196 220', INK, 6)}</g>
            <g data-e="happy">${thick('M101 214Q118 186 135 214M165 214Q182 186 199 214', INK, 6)}</g>
            <g data-e="sleep">${thick('M102 206Q118 220 134 206M166 206Q182 220 198 206', INK, 5)}</g></g>
          <g data-t="pocket"><path d="M78 244H222V278Q222 304 198 304H102Q78 304 78 278Z" fill="${PINK}"/><path data-p="gape" fill="${INK}"/><ellipse data-t="tongue" cx="150" rx="20" ry="8" fill="${RED}"/><path data-p="lip" class="k" stroke="${INK}" stroke-width="9"/><path data-p="lip" class="k" stroke="${YELLOW}" stroke-width="5.500"/><rect data-t="pull" x="200" width="11" height="24" rx="5" fill="${RED}"/></g>
          <g data-t="lid"><path d="${FLAP}" fill="${PURPLE}"/>${box(42, 126, 216, 9, 0, YELLOW)}${box(42, 135, 216, 9, 0, RED)}${box(42, 144, 216, 9, 0, PINK)}<path class="k" d="M62 104C70 88 86 79 104 75M70 112C76 102 84 95 94 91" stroke="${CREAM}" stroke-width="3.500"/>${box(131, 164, 38, 30, 7, YELLOW)}${box(141, 173, 18, 12, 3, CREAM)}</g></g></g>
      ${hose('armL')}${hose('armR')}${glove('handL')}${glove('handR')}</g>`);

    this.parts = {}; this.planes = [];
    for (const root of [this.back, this.front]) root.querySelectorAll('[data-t],[data-p],[data-b],[data-e]').forEach((el) => {
      if (el.dataset.b !== undefined) this.planes.push([el, +el.dataset.b]);
      const key = el.dataset.t || el.dataset.p || (el.dataset.e && `eye:${el.dataset.e}`);
      if (key) (this.parts[key] ||= []).push(el);
    });
    this.render();
  }

  set(name, attr, value) { this.parts[name].forEach((el) => el.setAttribute(attr, value)); }

  // Where a point of the body is after the squash and the lean. "plane" is true for points on the front.
  at(x, y, plane = false) {
    const { s } = this, k = 1 - .2 * Math.abs(s.turn), a = this.leanNow * Math.PI / 180;
    const dx = (plane ? s.turn * 12 + (x - 150) * k : x - 150) * s.sx, dy = (y - 320) * s.sy;
    return [150 + dx * Math.cos(a) - dy * Math.sin(a), 320 + this.dropNow - s.y + dx * Math.sin(a) + dy * Math.cos(a)];
  }

  // The same point in the picture that holds the mascot.
  out(x, y) { const [px, py] = this.at(x, y); return [this.s.x + (px - 150) * this.s.size, this.ground + (py - 382) * this.s.size]; }

  render() {
    const { s } = this, w = s.walk, step = Math.sin(s.phase), swing = Math.cos(s.phase), dir = s.dir || 1;
    this.ground = s.ground ?? 0;
    this.leanNow = s.lean + 7 * w * dir;
    this.dropNow = s.drop - Math.abs(step) * 12 * w;
    const root = `translate(${s.x} ${this.ground}) scale(${s.size}) translate(-150 -382)`;
    [this.back, this.slot, this.front].forEach((g) => g.setAttribute('transform', root));
    const high = Math.max(.35, 1 - s.y / 260);
    this.floor.setAttribute('transform', `translate(${s.x} ${this.ground}) scale(${s.size * high} ${s.size * high}) translate(-150 -382)`);

    this.set('body', 'transform', `translate(150 ${320 + this.dropNow - s.y}) rotate(${this.leanNow}) scale(${s.sx} ${s.sy}) translate(-150 -320)`);
    const k = 1 - .2 * Math.abs(s.turn);
    this.planes.forEach(([el, n]) => el.setAttribute('transform', `translate(${150 + s.turn * 12 - s.turn * 40 * n} ${-Math.abs(s.turn) * 5 * n}) scale(${k} 1) translate(-150 0)`));

    // The lid turns on its hinge: first it becomes thin at the front, then it stands up at the back.
    const lid = Math.cos(Math.PI * s.flap);
    this.set('lid', 'transform', `translate(0 66) scale(1 ${Math.max(lid, .001)}) translate(0 -66)`);
    this.set('lid', 'visibility', lid > 0 ? 'visible' : 'hidden');
    this.set('dome', 'transform', `translate(0 106) scale(1 ${Math.max(-lid, .001)}) translate(0 -106)`);
    this.set('dome', 'visibility', lid < 0 ? 'visible' : 'hidden');

    this.set('face', 'transform', `translate(${s.turn * 18} 0)`); this.set('pocket', 'transform', `translate(${s.turn * 11} 0)`);
    for (const e of ['open', 'tight', 'happy', 'sleep']) this.set(`eye:${e}`, 'visibility', s.eye === e ? 'visible' : 'hidden');
    for (const x of [118, 182]) { this.set(`eye${x}`, 'transform', `translate(${x} 207) scale(${s.wide} ${s.wide * s.blink})`); this.set(`pupil${x}`, 'transform', `translate(${s.lx * 7} ${s.ly * 7})`); }
    const mid = 260 + s.mouth * 22, edge = 262 - s.mouth * 8;
    this.set('lip', 'd', s.open > .04 ? `M94 ${edge}Q150 ${edge + 6} 206 ${edge}Q150 ${mid + 14 + s.open * 52} 94 ${edge}Z` : `M94 ${edge}Q150 ${mid + 8} 206 ${edge}`);
    this.set('gape', 'd', s.open > .04 ? `M94 ${edge}Q150 ${edge + 6} 206 ${edge}Q150 ${mid + 14 + s.open * 52} 94 ${edge}Z` : '');
    this.set('tongue', 'cy', edge + 14 + s.open * 14); this.set('tongue', 'visibility', s.open > .45 ? 'visible' : 'hidden'); this.set('pull', 'y', edge - 4);

    // Arms and legs bend by themselves, because their length does not change.
    const bend = ([x1, y1], [x2, y2], length, side) => {
      const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) || 1, off = Math.sqrt(Math.max(0, length * length - d * d)) * .95 * side;
      return `M${x1} ${y1}Q${(x1 + x2) / 2 - dy / d * off} ${(y1 + y2) / 2 + dx / d * off} ${x2} ${y2}`;
    };
    // The glass is in the hand on the side that the body turns to. "b" is then the pose of that hand, and "a" is the other hand.
    // At turn 0 the two hands meet at the middle and the glass stands upright, so it changes hands without a jump.
    const left = s.tool && s.turn < 0, out = s.tool ? Math.min(1, Math.abs(s.turn)) : 1, sway = swing * 34 * w * dir, lift = Math.abs(swing) * 14 * w;
    const hand = (x, y, move) => this.at(150 + (x - 150) * out * (left ? -1 : 1) + move, 240 + (y - 240) * out - lift);
    const a = hand(s.ax, s.ay, left ? -sway : sway), b = hand(s.bx, s.by, (left ? sway : -sway) * (1 - s.tool * .8)), [handL, handR] = left ? [b, a] : [a, b];
    this.set('armL', 'd', bend(this.at(50, 200, true), handL, 118, 1)); this.set('armR', 'd', bend(this.at(250, 200, true), handR, 118, -1));
    this.set('handL', 'transform', `translate(${handL}) scale(-1 1)`); this.set('handR', 'transform', `translate(${handR})`);
    for (const n of ['handL', 'handR']) { this.set(`tool:${n}`, 'visibility', s.tool && (n === 'handL') === left ? 'visible' : 'hidden'); this.set(`tool:${n}`, 'transform', `rotate(${s.tilt * out - 41 * (1 - out)})`); }
    const near = 1 - w * .45, footL = [150 - 44 * near + s.fl + swing * 44 * w, 378 - s.y - Math.max(0, step * dir) * 26 * w], footR = [150 + 44 * near + s.fr - swing * 44 * w, 378 - s.y - Math.max(0, -step * dir) * 26 * w];
    this.set('legL', 'd', bend(this.at(112, 314), [footL[0], footL[1] - 14], 66, w > .3 ? -dir : 1)); this.set('legR', 'd', bend(this.at(188, 314), [footR[0], footR[1] - 14], 66, w > .3 ? -dir : -1));
    const face = (side) => (w > .3 ? dir : side);
    this.set('footL', 'transform', `translate(${footL}) scale(${face(-1)} 1)`); this.set('footR', 'transform', `translate(${footR}) scale(${face(1)} 1)`);
  }
}

// Every mascot on the page is drawn again on each frame. Scene.jsx removes them again.
export const LIVE = [];
gsap.ticker.add(() => LIVE.forEach((m) => m.update()));
export function show(m, update = () => m.render()) { m.update = update; LIVE.push(m); update(); return m; }

// Small signs of life: it breathes, blinks, and looks around.
export function idle(m) {
  if (calm) return;
  gsap.to(m.s, { sy: '-=.03', sx: '+=.02', duration: .9, repeat: -1, yoyo: true, ease: 'sine.inOut' });
  gsap.timeline({ repeat: -1, repeatDelay: 1.7 }).to(m.s, { blink: .08, duration: .07 }).to(m.s, { blink: 1, duration: .1 });
  gsap.timeline({ repeat: -1, repeatDelay: 1.1 }).to(m.s, { turn: -.35, lx: -.8, duration: .35, ease: 'power3.inOut' }, 1).to(m.s, { turn: .4, lx: .8, duration: .45, ease: 'power3.inOut' }, 2.6).to(m.s, { lx: 0, turn: .2, duration: .3 }, 4);
}
