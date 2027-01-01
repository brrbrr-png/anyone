// Our own drawings, made as paper stickers: a cream border, a thin ink line, and a small shadow.
// Each item fits a 100 x 100 box.
export const INK = '#1D2733',
  CREAM = '#FAF8F0',
  GOLD = '#E3AF4C',
  RUST = '#C46A40',
  RED = '#A93B40',
  PINK = '#D3A09A',
  NAVY = '#2F4468',
  BLUE = '#5F8FB0',
  GREEN = '#41735E';

// "shape" gives the outline of the object for a border of width w. "art" is the object itself.
export function sticker(shape, art, { w = 8, edge = 1.8, depth = 3.2 } = {}) {
  const layer = (color, width, move = 0) =>
    `<g fill="${color}" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" ${move ? `transform="translate(${move} ${move})"` : ''}>${shape(width)}</g>`;
  const shadow = [1, 0.75, 0.5, 0.25].map((part) => layer(INK, w + edge, depth * part)).join('');
  return `${shadow}${layer(INK, w + edge)}${layer(CREAM, w)}<g class="art" stroke="${INK}" stroke-linejoin="round" stroke-linecap="round" fill="none">${art}</g>`;
}
export const box = (x, y, w, h, r, fill) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${fill ? `fill="${fill}"` : ''}/>`;
export const form = (d, fill) => `<path d="${d}" ${fill ? `fill="${fill}"` : ''}/>`;
export const dot = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" ${fill ? `fill="${fill}"` : ''}/>`;
export const thick = (d, color, w) => `<path class="k" d="${d}" fill="none" stroke="${color}" stroke-width="${w}"/>`;
const cord = (d, color, w) => thick(d, INK, w + 1.6) + thick(d, color, w); // a coloured line with an ink edge
const shine = (d) => `<path class="k" d="${d}" stroke="${CREAM}" stroke-width="1.6"/>`;
const words = (x, y, size, text, color, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" font-family="'Special Gothic Expanded One',sans-serif" fill="${color}" stroke="none" text-anchor="middle" ${extra}>${text}</text>`;

const BROLLY = 'M50 14C28 14 11 28 8 50Q18 42 29 50Q39 42 50 50Q61 42 71 50Q82 42 92 50C89 28 72 14 50 14Z',
  HOOK = 'M50 48V79q0 9 9 9t9-8';
const COAT = 'M36 13L20 20 9 60 22 64 27 46V88H73V46L78 64 91 60 80 20 64 13Z';
const LEAD = 'M36 40C17 36 12 51 16 64S34 85 50 78 62 66 73 69';
const PENCIL = 'M87.700 16.600L80.300 11.400 56.300 45.400 53.700 57 63.700 50.600Z';
const GRIP = 'M34 43C36 27 44 22 55 22H78Q85 22 85 30V43';
const REDWIRE = 'M43 80C42 95 15 94 16 70',
  INKWIRE = 'M57 80C58 95 85 94 84 70';
const KURTA = 'M37 9L20 17 10 56 22 60 27 43V90H73V43L78 60 90 56 80 17 63 9Z';
const SAREE = 'M38 12L25 19 21 35 32 39 34 50 21 91H81L68 50 70 38 80 34 75 19 60 12Q50 22 38 12Z',
  PALLU = 'M66 15L75 19 90 70 77 73Z';
const SHOE = 'M8 36L31 34Q34 46 48 50L74 56Q95 60 95 72V74H8Z';
const CALC = 'M29 8H66L78 18V86Q78 92 72 92H33L23 83V14Q23 8 29 8Z';

export const DRAW = {
  calc: sticker(
    () => form(CALC),
    form(CALC, RUST) +
      form('M69.500 83L77 91') +
      box(23, 8, 47, 77, 6, GOLD) +
      box(28, 13, 37, 16, 2.5, INK) +
      words(46.5, 23.4, 6.4, '0.7734', '#C9DDE6') +
      form('M28 33.500H40', RED) +
      [0, 1, 2, 3]
        .flatMap((r) =>
          [0, 1, 2, 3].map((c) => {
            const x = 28 + c * 9.8,
              y = 38 + r * 11,
              top = c === 3 ? [RED, PINK, BLUE, GREEN][r] : CREAM;
            return box(x, y, 7.8, 8.4, 1.8, INK) + box(x, y, 7.8, 6.6, 1.8, top);
          }),
        )
        .join(''),
  ),
  brolly: sticker(
    (w) => form(BROLLY) + `<path d="${HOOK}M50 14V9" fill="none" stroke-width="${w + 5}"/>`,
    cord('M50 14V9', GOLD, 3) +
      cord(HOOK, BLUE, 4.6) +
      form('M50 14C28 14 11 28 8 50Q18 42 29 50C30 34 38 20 50 14Z', RED) +
      form('M50 14C38 20 30 34 29 50Q39 42 50 50Z', CREAM) +
      form('M50 14V50Q61 42 71 50C70 34 62 20 50 14Z', RED) +
      form('M50 14C62 20 70 34 71 50Q82 42 92 50C89 28 72 14 50 14Z', PINK) +
      shine('M17 37C20 29 26 24 31 21'),
  ),
  coat: sticker(
    () => form(COAT),
    form(COAT, '#FFFEFA') +
      form('M20 20L9 60 22 64 27 46 29 30Z', '#C9DDE6') +
      form('M80 20L91 60 78 64 73 46 71 30Z', '#C9DDE6') +
      form('M42 12L50 34 58 12Z', PINK) +
      form('M36 13L30 24 38 27 50 44 62 27 70 24 64 13 58 11 50 34 42 11Z', CREAM) +
      form('M50 44V88') +
      [54, 66, 78].map((y) => dot(54, y, 1.7, INK)).join('') +
      form('M59 50H69V61H59Z', CREAM) +
      cord('M63 53V45', RED, 2) +
      cord('M66.500 53V47', BLUE, 2) +
      form('M31 70H43V82H31Z', CREAM) +
      form('M33 52c3-4 6 0 9-1s2 5 0 6 0 4-3 4-3-3-5-3-3-3-1-6Z', GREEN),
  ),
  charger: sticker(
    (w) =>
      form('M36 22L43 14H90V42L83 51H36Z') +
      `<path d="${LEAD}" fill="none" stroke-width="${w + 5}"/>` +
      box(71, 60, 15, 18, 3) +
      form('M86 64H92V74H86Z'),
    cord(LEAD, PINK, 4) +
      form('M36 22L43 14H90L83 22Z', PINK) +
      form('M83 22L90 14V42L83 51Z', NAVY) +
      box(36, 22, 47, 29, 1.5, BLUE) +
      form('M64 25L52 38H59L55 48 68 34H61Z', GOLD) +
      dot(77, 28, 2, GREEN) +
      form('M40 27H48M40 31H46') +
      box(86, 64, 6, 3, 0.5, CREAM) +
      box(86, 71, 6, 3, 0.5, CREAM) +
      box(71, 60, 15, 18, 3, GOLD) +
      form('M75 64V74M79 64V74'),
  ),
  drafter: sticker(
    () => `<path fill-rule="evenodd" d="M13 14L83 86 80 90H14L10 86V17ZM27 48V70H49Z"/>` + form(PENCIL),
    `<path fill-rule="evenodd" d="M13 18L83 86 80 90H14L10 86ZM27 48V70H49Z" fill="${RUST}"/><path fill-rule="evenodd" d="M13 14L83 86H13ZM25 44V72H52Z" fill="${GOLD}"/>` +
      [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => form(`M${20 + n * 6} 86V${n % 4 ? 82 : 78}`)).join('') +
      words(20, 64, 5, '45°', INK, 'transform="rotate(-90 20 64)"') +
      form('M83.100 23.100L75.700 17.900 56.300 45.400 63.700 50.600Z', RED) +
      form('M79.400 20.500L60 48') +
      form('M87.700 16.600L80.300 11.400 75.700 17.900 83.100 23.100Z', PINK) +
      form('M56.300 45.400L53.700 57 63.700 50.600Z', CREAM) +
      form('M54.500 53.500L53.700 57 57 55Z', INK),
  ),
  iron: sticker(
    (w) =>
      form('M8 70C11 50 30 41 54 41H84Q89 41 89 46V70L91 79H4Z') +
      `<path d="${GRIP}" fill="none" stroke-width="${w + 9}"/>`,
    cord(GRIP, GOLD, 8) +
      form('M8 70C11 50 30 41 54 41H84Q89 41 89 46V70Z', RED) +
      form('M10 63Q11 60 13 57H89V63Z', CREAM) +
      form('M8.500 68Q9 65 10 63H89V70H8Z', PINK) +
      box(4, 70, 87, 9, 2, BLUE) +
      form('M12 75H18M24 75H30M36 75H42M48 75H54M60 75H66M72 75H78') +
      dot(70, 55, 9, CREAM) +
      form('M70 55V48.500M64 55H65.500M74.500 55H76') +
      shine('M20 55C25 49 32 46 40 45'),
  ),
  board: sticker(
    (w) =>
      form('M8 38L15 29H93V54L86 65H8Z') +
      `<path d="M9 54C2 66 8 82 24 80S44 74 54 84" fill="none" stroke-width="${w + 5}"/>`,
    cord('M9 54C2 66 8 82 24 80S44 74 54 84', RED, 4) +
      form('M8 38L15 29H93L86 38Z', GOLD) +
      form('M86 38L93 29V54L86 65Z', RUST) +
      box(8, 38, 78, 27, 1.5, NAVY) +
      [12, 31, 50]
        .map(
          (x) =>
            box(x, 42.5, 16, 18, 3, CREAM) +
            dot(x + 4.5, 49, 1.5, INK) +
            dot(x + 11.5, 49, 1.5, INK) +
            dot(x + 8, 55.5, 2.2, INK),
        )
        .join('') +
      box(71, 43, 10, 17, 2, INK) +
      form('M71 51L73 43H79Q81 43 81 45V51Z', GREEN),
  ),
  meter: sticker(
    (w) =>
      box(29, 9, 42, 74, 8) +
      `<path d="${REDWIRE}${INKWIRE}" fill="none" stroke-width="${w + 4}"/>` +
      form('M12 44H20V70H12ZM80 44H88V70H80ZM16 44V36M84 44V36'),
    cord(REDWIRE, RED, 3) +
      cord(INKWIRE, BLUE, 3) +
      form('M16 44V36M84 44V36') +
      box(12, 44, 8, 26, 2, RED) +
      box(80, 44, 8, 26, 2, BLUE) +
      box(29, 9, 42, 74, 8, GOLD) +
      box(35, 15, 30, 16, 2.5, INK) +
      words(50, 26, 7.4, 'ZAP', '#C9DDE6') +
      dot(50, 53, 16, INK) +
      [
        [PINK, 'M50 53L50 38A15 15 0 0 1 65 53Z'],
        [GREEN, 'M50 53L65 53A15 15 0 0 1 50 68Z'],
        [BLUE, 'M50 53L50 68A15 15 0 0 1 35 53Z'],
        [CREAM, 'M50 53L35 53A15 15 0 0 1 50 38Z'],
      ]
        .map(([c, d]) => form(d, c))
        .join('') +
      dot(50, 53, 6.5, INK) +
      thick('M50 53L58 45', CREAM, 2.6) +
      dot(43, 77, 2, RED) +
      dot(57, 77, 2, BLUE),
  ),
  book: sticker(
    () => form('M20 13Q20 10 23 10H70L79 19V89H29L20 80Z'),
    form('M70 10L79 19V89H29L20 80H70Z', CREAM) +
      form('M73 16V83H24M76 18V86H27') +
      box(20, 10, 50, 70, 3, BLUE) +
      form('M23 10H29V80H23Q20 80 20 77V13Q20 10 23 10Z', RUST) +
      box(35, 20, 28, 22, 2, GOLD) +
      form('M40 28H58M40 34H53') +
      form('M35 52H63M35 58H55') +
      form('M58 72V94L62 90 66 94V72Z', RED),
  ),
  phones: sticker(
    (w) =>
      `<path d="M19 56V48a31 31 0 0 1 62 0V56" fill="none" stroke-width="${w + 10}"/>` +
      box(9, 50, 20, 34, 8) +
      box(71, 50, 20, 34, 8),
    cord('M19 56V48a31 31 0 0 1 62 0V56', NAVY, 9) +
      box(23, 53, 8, 28, 4, INK) +
      box(69, 53, 8, 28, 4, INK) +
      box(9, 50, 18, 34, 7, RED) +
      box(73, 50, 18, 34, 7, RED) +
      box(12.5, 57, 6, 20, 3, GOLD) +
      box(81.5, 57, 6, 20, 3, GOLD) +
      shine('M25 34C29 26 36 21 44 20'),
  ),
  shirt: sticker(
    () => form('M34 13L10 26 17 47 28 42V87H72V42L83 47 90 26 66 13Q50 27 34 13Z'),
    form('M34 13L10 26 17 47 28 42V87H72V42L83 47 90 26 66 13Q50 27 34 13Z', RUST) +
      form('M34 13Q50 34 66 13L61 11Q50 20 39 11Z', CREAM) +
      form('M12.500 34L28 27V42L17 47ZM87.500 34L72 27V42L83 47Z', GOLD) +
      box(28, 54, 44, 7, 0, CREAM) +
      box(28, 61, 44, 7, 0, RED) +
      form('M28 82H72'),
  ),
  formal: sticker(
    () => form('M34 13L15 21 8 58 21 62 27 45V88H73V45L79 62 92 58 85 21 66 13Z'),
    form('M34 13L15 21 8 58 21 62 27 45V88H73V45L79 62 92 58 85 21 66 13Z', '#FFFEFA') +
      form('M27 45V31M73 45V31') +
      box(46, 24, 8, 64, 0, PINK) +
      form('M36 11L30 24 41 33 50 22 59 33 70 24 64 11 50 20Z', PINK) +
      [36, 47, 58, 69, 80].map((y) => dot(50, y, 1.7, INK)).join('') +
      form('M57 42H68V54L62.500 58 57 54Z', PINK) +
      form('M9.200 52L22.500 56.500 21 62 8 58ZM90.800 52L77.500 56.500 79 62 92 58Z', PINK),
  ),
  bat: sticker(
    () => `<g transform="rotate(38 50 50)">${box(39, 32, 22, 60, 7)}${box(45.5, 2, 9, 34, 4)}</g>` + dot(78, 74, 11),
    `<g transform="rotate(38 50 50)">${box(45.5, 2, 9, 34, 4, BLUE)}${form('M45.500 9H54.500M45.500 15H54.500M45.500 21H54.500')}${box(39, 32, 22, 60, 7, GOLD)}${form('M50 32V92', RUST)}${box(39, 48, 22, 12, 0, RED)}${words(50, 56.5, 6.2, 'SIX', CREAM)}</g>` +
      dot(78, 74, 11, RED) +
      form('M71 66Q79 74 74 84M75 63.500Q84 73 79 85') +
      shine('M83 67q3 2 3 5'),
  ),
  lamp: sticker(
    (w) =>
      box(20, 80, 44, 9, 4) +
      `<path d="M42 80L30 52L54 34" fill="none" stroke-width="${w + 6}"/>` +
      form('M46 24L62 10 90 44 58 52Z'),
    cord('M42 80L30 52L54 34', RUST, 5) +
      dot(30, 52, 5, GOLD) +
      box(20, 80, 44, 9, 4, NAVY) +
      form('M58 52Q78 62 90 44L78 40Z', CREAM) +
      form('M46 24L62 10 90 44Q76 40 58 52Z', RED) +
      form('M46 24L54 17 71 41 58 52Z', PINK) +
      dot(30, 84.5, 1.8, GOLD),
  ),
  care: sticker(
    (w) =>
      form('M12 34L20 26H92V74L84 84H12Z') +
      `<path d="M38 28V19Q38 14 43 14H63Q68 14 68 19V28" fill="none" stroke-width="${w + 6}"/>`,
    cord('M38 28V19Q38 14 43 14H63Q68 14 68 19V28', BLUE, 5) +
      form('M12 34L20 26H92L84 34Z', CREAM) +
      form('M84 34L92 26V74L84 84Z', RED) +
      box(12, 34, 72, 50, 2, PINK) +
      form('M12 72H84') +
      dot(48, 56, 15, CREAM) +
      form('M48 65C38 58 38 49 43.500 49Q47 49 48 52.500Q49 49 52.500 49C58 49 58 58 48 65Z', RED),
  ),
  football: sticker(
    () => dot(50, 50, 37),
    dot(50, 50, 37, CREAM) +
      form('M50 37L62 46 57.500 60H42.500L38 46Z', INK) +
      form('M50 37V25M62 46L74 41M57.500 60L65 71M42.500 60L35 71M38 46L26 41') +
      form(
        'M50 25L38 17Q50 11 62 17ZM74 41L79 27Q87 37 87 48ZM65 71L78 69Q72 80 60 85.500ZM35 71L22 69Q28 80 40 85.500ZM26 41L21 27Q13 37 13 48Z',
        INK,
      ),
  ),
  racket: sticker(
    (w) =>
      `<g transform="rotate(-38 50 50)"><ellipse cx="50" cy="29" rx="20" ry="25"/>${box(48, 52, 4, 18, 1)}${box(45.5, 68, 9, 28, 3)}</g>`,
    `<g transform="rotate(-38 50 50)"><ellipse cx="50" cy="29" rx="20" ry="25" fill="${BLUE}"/><ellipse cx="50" cy="29" rx="16" ry="21" fill="${CREAM}"/>${form('M41 12V46M47 8.500V49.500M53 8.500V49.500M59 12V46M36 20H64M34 27H66M35 34H65M38 41H62')}${box(48, 53, 4, 17, 1, GOLD)}${box(45.5, 68, 9, 28, 3, RED)}${form('M45.500 75L54.500 72M45.500 82L54.500 79M45.500 89L54.500 86')}</g>`,
  ),
  stapler: sticker(
    () => box(8, 74, 84, 12, 4) + form('M12 60L17 40Q19 31 30 31H76Q92 31 92 50V76H72V68H16Z'),
    box(8, 74, 84, 12, 4, BLUE) +
      form('M73 56H92V74H73Z', NAVY) +
      form('M13 58H78V67H17Z', CREAM) +
      form('M20 67V73') +
      form('M12 59L17 40Q19 31 30 31H76Q92 31 92 50V59Z', RED) +
      form('M15.500 50H91.500', GOLD) +
      box(40, 40, 26, 9, 2, GOLD) +
      shine('M23 42Q25 37 31 37') +
      dot(82, 66, 2.6, GOLD),
  ),
  drawboard: sticker(
    () => box(12, 12, 78, 74, 4) + box(5, 50, 90, 27, 3),
    box(12, 12, 78, 74, 4, RUST) +
      box(21, 19, 60, 58, 1, CREAM) +
      dot(44, 38, 12, GOLD) +
      form('M58 48L76 48 67 28Z', PINK) +
      form('M32 38H56M44 26V50') +
      dot(24, 22, 1.6, RED) +
      dot(78, 22, 1.6, RED) +
      box(10, 60, 85, 7, 1, BLUE) +
      [24, 34, 44, 54, 64, 74, 84].map((x) => form(`M${x} 60V63`)).join('') +
      box(5, 50, 10, 27, 2, RED),
  ),
  typec: sticker(
    (w) =>
      box(12, 24, 42, 40, 8) +
      box(20, 12, 5, 14, 1) +
      box(41, 12, 5, 14, 1) +
      `<path d="M33 64V72Q33 88 51 88T70 72V52" fill="none" stroke-width="${w + 5}"/>` +
      box(60, 28, 20, 26, 5) +
      box(63, 14, 14, 16, 5),
    cord('M33 64V72Q33 88 51 88T70 72V52', GOLD, 4) +
      box(20, 12, 5, 13, 1, CREAM) +
      box(41, 12, 5, 13, 1, CREAM) +
      box(12, 24, 42, 40, 8, GREEN) +
      box(18, 31, 30, 26, 5, CREAM) +
      words(33, 49.5, 14, 'C', INK) +
      box(63, 14, 14, 16, 5, CREAM) +
      form('M67 21H73') +
      box(60, 28, 20, 26, 5, NAVY) +
      form('M65 36H75M65 41H75M65 46H75'),
  ),
  hdmi: sticker(
    (w) =>
      `<path d="M26 54V68Q26 88 50 88T74 68V54" fill="none" stroke-width="${w + 6}"/>` +
      [26, 74]
        .map((x) => form(`M${x - 11} 12H${x + 11}V24L${x + 7} 30H${x - 7}L${x - 11} 24Z`) + box(x - 15, 29, 30, 27, 5))
        .join(''),
    cord('M26 54V68Q26 88 50 88T74 68V54', RUST, 5) +
      [
        [26, BLUE],
        [74, RED],
      ]
        .map(
          ([x, c]) =>
            form(`M${x - 11} 12H${x + 11}V24L${x + 7} 30H${x - 7}L${x - 11} 24Z`, CREAM) +
            form(`M${x - 6} 18H${x + 6}`) +
            box(x - 15, 29, 30, 27, 5, c) +
            words(x, 45, 5.8, 'HDMI', CREAM),
        )
        .join(''),
  ),
  projector: sticker(
    () => box(7, 34, 86, 42, 9) + box(16, 74, 12, 8, 2) + box(72, 74, 12, 8, 2) + box(18, 28, 26, 10, 3),
    box(16, 74, 12, 8, 2, INK) +
      box(72, 74, 12, 8, 2, INK) +
      box(18, 28, 26, 10, 3, GOLD) +
      box(7, 34, 86, 42, 9, NAVY) +
      form('M7 64H93V67Q93 76 84 76H16Q7 76 7 67Z', PINK) +
      form('M16 44H38M16 50H38M16 56H38') +
      dot(66, 54, 18, GOLD) +
      dot(66, 54, 13, INK) +
      dot(66, 54, 9.5, BLUE) +
      shine('M60 52Q61 47 66 46.500') +
      dot(46, 44, 2.2, GREEN),
  ),
  blazer: sticker(
    () => form('M34 13L16 20 7 60 20 64 26 46V87H74V46L80 64 93 60 84 20 66 13Z'),
    form('M34 13L16 20 7 60 20 64 26 46V87H74V46L80 64 93 60 84 20 66 13Z', NAVY) +
      form('M26 46V30M74 46V30') +
      form('M40 12L50 54 60 12Z', CREAM) +
      form('M47 17H53L55 40 50 48 45 40Z', RED) +
      form('M36 12L29 27 37 31 34 36 50 58 45 34 41 12Z', PINK) +
      form('M64 12L71 27 63 31 66 36 50 58 55 34 59 12Z', PINK) +
      form('M50 58V87') +
      dot(54.5, 64, 2.2, GOLD) +
      dot(54.5, 74, 2.2, GOLD) +
      form('M31 68H43M58 68H70') +
      form('M62 45L64 40 67 43 70 40V46H62Z', GOLD),
  ),
  tie: sticker(
    () => form('M38 8H62L57 25 67 74 50 93 33 74 43 25Z'),
    form('M43.500 24H56.500L67 74 50 93 33 74Z', RED) +
      form('M39.500 44L58.500 34 60.200 42 37.800 53Z', GOLD) +
      form('M35.300 64L62.800 54 64.500 62 33.600 73Z', GOLD) +
      form('M38 8H62L57 25H43Z', RUST) +
      shine('M44 12L46 20'),
  ),
  raincoat: sticker(
    () => dot(50, 25, 17) + form('M36 30L18 37 8 66 21 71 27 58V91H73V58L79 71 92 66 82 37 64 30Z'),
    form('M36 30L18 37 8 66 21 71 27 58V91H73V58L79 71 92 66 82 37 64 30Z', GOLD) +
      form('M27 58V46M73 58V46') +
      dot(50, 25, 17, GOLD) +
      dot(50, 27, 11, NAVY) +
      form('M36 34Q50 52 64 34L67 40Q50 58 33 40Z', RUST) +
      form('M50 49V91') +
      [58, 68, 78].map((y) => box(46, y, 8, 4, 2, RED)).join('') +
      form('M31 70H42V80H31ZM58 70H69V80H58Z', RUST) +
      shine('M39 18Q43 12 49 12'),
  ),
  rope: sticker(
    (w) =>
      `<path d="M22 40C8 104 46 98 50 68S92 104 78 40" fill="none" stroke-width="${w + 6}"/>` +
      box(14, 8, 16, 38, 7) +
      box(70, 8, 16, 38, 7),
    cord('M22 40C8 104 46 98 50 68S92 104 78 40', BLUE, 5) +
      [14, 70].map((x) => box(x, 8, 16, 38, 7, RED) + box(x, 17, 16, 7, 0, GOLD) + box(x, 30, 16, 7, 0, GOLD)).join(''),
  ),
  bucket: sticker(
    (w) =>
      form('M16 36H84L75 86Q74 91 69 91H31Q26 91 25 86Z') +
      '<ellipse cx="50" cy="36" rx="34" ry="9"/>' +
      `<path d="M18 36C18 2 82 2 82 36" fill="none" stroke-width="${w + 5}"/>`,
    cord('M18 36C18 2 82 2 82 36', RUST, 4) +
      form('M16 36L25 86Q26 91 31 91H69Q74 91 75 86L84 36Z', GREEN) +
      `<ellipse cx="50" cy="36" rx="34" ry="9" fill="${CREAM}"/><ellipse cx="50" cy="37" rx="27" ry="5.500" fill="${BLUE}"/>` +
      form('M19 52Q50 64 81 52L79.500 60Q50 72 20.500 60Z', RED) +
      shine('M28 70L31 84') +
      dot(18, 37, 3, GOLD) +
      dot(82, 37, 3, GOLD),
  ),
  screws: sticker(
    () =>
      [-36, 36]
        .map((r) => `<g transform="rotate(${r} 50 52)">${box(41, 4, 18, 42, 7)}${box(46, 44, 8, 46, 1)}</g>`)
        .join(''),
    [
      [36, GOLD, RED, 'M45.500 84H54.500L52.500 91H47.500Z'],
      [-36, RED, GOLD, 'M46 84H54L50 92Z'],
    ]
      .map(
        ([r, a, b, tip]) =>
          `<g transform="rotate(${r} 50 52)">${box(47, 44, 6, 42, 1, CREAM)}${form(tip, BLUE)}${box(41, 4, 18, 42, 7, a)}${form('M46 11V36M54 11V36')}${box(41, 38, 18, 6, 1, b)}</g>`,
      )
      .join(''),
  ),
  hotbag: sticker(
    () => form('M31 36Q21 36 21 46V82Q21 92 31 92H69Q79 92 79 82V46Q79 36 69 36H60V24H40V36Z') + box(37, 8, 26, 18, 4),
    form('M31 36Q21 36 21 46V82Q21 92 31 92H69Q79 92 79 82V46Q79 36 69 36H60V22H40V36Z', RED) +
      box(37, 8, 26, 14, 4, BLUE) +
      form('M43 8V22M50 8V22M57 8V22') +
      box(36, 27, 28, 6, 2, GOLD) +
      box(29, 45, 42, 39, 6, PINK) +
      form('M50 78C36 68 36 55 43.500 55Q48.500 55 50 60Q51.500 55 56.500 55C64 55 64 68 50 78Z', CREAM),
  ),
  thermo: sticker(
    () => `<g transform="rotate(42 50 50)">${box(38, 0, 24, 72, 11)}${box(45, 70, 10, 28, 5)}</g>`,
    `<g transform="rotate(42 50 50)">${box(45, 68, 10, 30, 5, GOLD)}${box(38, 0, 24, 72, 11, CREAM)}${form('M38 58H62V61Q62 72 51 72H49Q38 72 38 61Z', GREEN)}${box(42, 22, 16, 31, 3, INK)}${words(50, 40, 8, '37°', '#C9DDE6', 'transform="rotate(-90 50 37.500)"')}${dot(50, 12, 5, RED)}</g>`,
  ),
  pad: sticker(
    () => form('M37 16Q37 6 50 6T63 16V34Q80 34 80 50T63 66V84Q63 94 50 94T37 84V66Q20 66 20 50T37 34Z'),
    form('M37 16Q37 6 50 6T63 16V34Q80 34 80 50T63 66V84Q63 94 50 94T37 84V66Q20 66 20 50T37 34Z', PINK) +
      form('M43 20Q43 13 50 13T57 20V80Q57 87 50 87T43 80Z', CREAM) +
      form('M27 45V55M73 45V55') +
      form('M50 27V34M50 40V47M50 53V60M50 66V73'),
  ),
  kurta: sticker(
    () => form(KURTA),
    form(KURTA, BLUE) +
      form('M27 43V29M73 43V29') +
      form('M12 49L24 53 22 60 10 56ZM88 49L76 53 78 60 90 56Z', GOLD) +
      form('M27 82H73V90H27Z', GOLD) +
      form('M34 90V74M66 90V74') +
      form('M37 9L44 5H56L63 9 50 19Z', NAVY) +
      form('M45 16H55V48L50 52 45 48Z', CREAM) +
      [24, 32, 40].map((y) => dot(50, y, 1.8, RED)).join('') +
      shine('M31 34V60'),
  ),
  saree: sticker(
    () => form(SAREE) + form(PALLU),
    form(PALLU, RED) +
      form('M75 57L87 54 89 64 77 67Z', GOLD) +
      form('M80 66V72M84 65V71M88 64V70') +
      form(SAREE, NAVY) +
      form('M34 50H68L81 91H21Z', RED) +
      form('M24 82H78L81 91H21Z', GOLD) +
      form('M44 50L39 82M50 50V82M56 50L61 82') +
      form('M60 13L74 19 55 54H33L34 45Z', RED) +
      form('M60 13L65 15 41 54H33L34 45Z', GOLD) +
      dot(58, 38, 1.7, GOLD) +
      dot(64, 27, 1.7, GOLD),
  ),
  shoes: sticker(
    () => form(SHOE) + form('M7 72H37V84H7ZM7 70H95V77H7Z'),
    form(SHOE, NAVY) +
      form('M8 36L31 34Q34 45 45 49L38 56Q20 54 8 44Z', PINK) +
      form('M71 55Q63 62 66 73') +
      form('M8 58Q28 56 36 73') +
      form('M44 57L52 50M52 60L60 52') +
      box(7, 71, 88, 6, 2, RUST) +
      box(7, 74, 28, 10, 2, INK) +
      shine('M78 62Q86 64 88 68'),
  ),
  steamer: sticker(
    (w) =>
      box(30, 10, 34, 24, 6) +
      form('M40 32H54L60 88H34Z') +
      `<path d="M74 14q6 5 0 10M83 14q6 5 0 10" fill="none" stroke-width="${w + 4}"/>`,
    cord('M74 14q6 5 0 10M83 14q6 5 0 10', BLUE, 3) +
      form('M40 32H54L60 88H34Z', GOLD) +
      box(30, 10, 34, 24, 6, NAVY) +
      form('M56 15V29M60 17V27') +
      box(42, 42, 11, 14, 4, RED) +
      form('M36 72H58L60 88H34Z', PINK) +
      shine('M35 17Q36 14 40 14'),
  ),
  scale: sticker(
    () => form('M18 16H82L92 78Q92 86 84 86H16Q8 86 8 78Z'),
    form('M18 16H82L92 78Q92 86 84 86H16Q8 86 8 78Z', BLUE) +
      form('M8.500 74H91.500V78Q92 86 84 86H16Q8 86 8 78Z', NAVY) +
      box(34, 22, 32, 17, 4, CREAM) +
      form('M40 35V31M45 35V29M55 35V29M60 35V31M50 36L54 26') +
      form('M26 48H44V66H23ZM56 48H74L77 66H56Z', PINK),
  ),
  // For an item that has no drawing yet: a plain box. It never shows a wrong item.
  parcel: sticker(
    () => form('M10 34L50 20 90 34V74L50 92 10 74Z'),
    form('M10 34L50 50V92L10 74Z', RUST) +
      form('M90 34L50 50V92L90 74Z', GOLD) +
      form('M10 34L50 20 90 34 50 50Z', CREAM) +
      form('M27 28L67 43.200V54L74 51V40.500L35 25.200Z', RED) +
      words(30, 71, 21, '?', INK, 'transform="skewY(22) translate(0 -12)"'),
  ),
};
// The same sticker from behind: only the paper, without the picture.
export const BACK = Object.fromEntries(
  Object.entries(DRAW).map(([k, v]) => [k, v.slice(0, v.indexOf('<g class="art"'))]),
);

// Small stickers for the menu. "f" marks the parts that lose their colour when the page is not open.
const f = (d, fill) => `<path class="f" d="${d}" fill="${fill}"/>`;
export const SMALL = {
  hand: [
    f(
      'M7 13V6.600a1.600 1.600 0 0 1 3.200 0V4.200a1.600 1.600 0 0 1 3.200 0v1.200a1.600 1.600 0 0 1 3.200 0V7.600a1.600 1.600 0 0 1 3.200 0v7c0 4-2.800 6.400-6.600 6.400-3 0-4.600-1-6.200-3.200L3.600 14.200a1.700 1.700 0 0 1 2.700-2Z',
      PINK,
    ) + '<path d="M10.200 6.600V11M13.400 5.600V11M16.600 7.800V11.400"/>',
  ],
  clock: [f('M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z', BLUE) + '<path d="M12 7V12L15.500 14.200"/>'],
  package: [
    f('M12 2.800L20 7.300 12 11.800 4 7.300Z', GOLD) +
      f('M4 7.300L12 11.800V21L4 16.500Z', RUST) +
      f('M20 7.300L12 11.800V21L20 16.500Z', RED),
  ],
  user: [
    f('M4 21C4 15.800 7 13.400 12 13.400S20 15.800 20 21Z', GREEN) +
      f('M12 3a4.400 4.400 0 1 0 0 8.800a4.400 4.400 0 1 0 0-8.800Z', PINK),
  ],
  bell: [
    f('M9.300 18a2.700 2.700 0 0 0 5.400 0Z', RUST) +
      f(
        'M12 3C8 3 6 6 6 9.500 6 13.500 5 15.500 3.500 17.500H20.500C19 15.500 18 13.500 18 9.500 18 6 16 3 12 3Z',
        GOLD,
      ),
  ],
  'map-pin': [
    f('M12 21.500C8 17.500 5 14 5 9.800a7 7 0 0 1 14 0C19 14 16 17.500 12 21.500Z', RED) +
      f('M12 7a2.800 2.800 0 1 0 0 5.600a2.800 2.800 0 1 0 0-5.600Z', CREAM),
  ],
};
// Simple line icons from Lucide.
export const ICONS = {
  search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
};
