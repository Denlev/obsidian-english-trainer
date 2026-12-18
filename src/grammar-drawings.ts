/*
 * Line drawings for grammar topics: a ball in the theme's accent colour and a few simple objects.
 * Colours come from CSS (.ew-pic-*), so the drawings follow the light and dark themes.
 */

export type Shape = [tag: "path" | "circle" | "rect" | "ellipse" | "text", cls: string, attrs: Record<string, string | number>];

const path = (cls: string, d: string): Shape => ["path", cls, { d }];
const rect = (cls: string, x: number, y: number, width: number, height: number, rx = 1.5): Shape => ["rect", cls, { x, y, width, height, rx }];
const ball = (cx: number, cy: number, r = 7.5): Shape[] => [
  ["circle", "ball", { cx, cy, r }],
  ["circle", "shine", { cx: cx - r * 0.32, cy: cy - r * 0.34, r: r * 0.24 }],
];
const ground = (y = 62, from = 12, to = 84): Shape => path("ground", `M${from} ${y}H${to}`);
const top = (cls: string, x: number, y: number, w: number, d: number): Shape => path(cls, `M${x} ${y}l${d} ${-d}h${w}l${-d} ${d}z`);
const side = (x: number, y: number, w: number, height: number, d: number): Shape => path("side", `M${x + w} ${y}l${d} ${-d}v${height}l${-d} ${d}z`);
const box = (x: number, y: number, w: number, height: number, d = 8): Shape[] => [top("top", x, y, w, d), side(x, y, w, height, d), rect("front", x, y, w, height)];
const gap = (d: string): Shape => path("gap", d);
/** Dashed way ending with an arrowhead at x, y pointing to `angle` (0 is right, 90 is down). */
const way = (d: string, x: number, y: number, angle = 0): Shape[] => [
  path("way", d),
  ["path", "head", { d: "M-6 -4.5L0 0L-6 4.5", transform: `translate(${x} ${y}) rotate(${angle})` }],
];
const road = (y: number): Shape[] => [rect("side", 4, y, 88, 28, 0), path("lane", `M12 ${y + 14}H24M36 ${y + 14}H48M60 ${y + 14}H72`)];
const slab = (y: number): Shape[] => [top("top", 20, y, 48, 8), rect("front", 20, y, 48, 5, 1)];

export const DRAWINGS: Record<string, Shape[]> = {
  // place
  at: [ground(), path("line", "M56 62V16"), rect("top", 44, 10, 24, 15, 3), path("line", "M50 17.5h12"), ...ball(44, 54.5)],
  in: [ground(), top("inside", 26, 36, 36, 10), side(26, 36, 36, 26, 10), rect("front", 26, 36, 36, 26), rect("glass", 26, 36, 36, 26), ...ball(44, 50, 10.5)],
  on: [ground(), ...box(28, 36, 32, 26), ...ball(48, 25)],
  under: [ground(), ...slab(28), path("line", "M24 33v29M64 33v29M72 28v26"), ...ball(44, 54.5)],
  above: [ground(), ...box(28, 44, 32, 18), ...ball(48, 13), gap("M48 24v10")],
  below: [...slab(18), gap("M44 28v16"), ground(), ...ball(44, 54.5)],
  "next to": [ground(), ...box(42, 36, 28, 26), ...ball(33.5, 54.5)],
  near: [ground(), ...box(54, 36, 24, 26), ...ball(20, 54.5), gap("M31 54.5h19")],
  between: [ground(62, 6, 92), ...box(10, 38, 20, 24, 7), ...box(62, 38, 20, 24, 7), ...ball(49, 54.5)],
  among: [...box(38, 16, 14, 12, 5), ...box(12, 32, 14, 12, 5), ...box(64, 32, 14, 12, 5), ...ball(47, 40), ...box(22, 54, 14, 12, 5), ...box(56, 54, 14, 12, 5)],
  behind: [ground(54), ...ball(65, 42, 12), ...box(24, 36, 32, 26)],
  "in front of": [ground(50), ...box(34, 22, 32, 28), ...ball(40, 53, 12)],
  // movement: the ball is where it starts
  to: [ground(), ...box(58, 36, 24, 26), ...ball(16, 54.5), ...way("M28 54.5H52", 55, 54.5)],
  towards: [ground(), ...box(72, 42, 14, 20, 6), ...ball(14, 54.5), ...way("M26 54.5H44", 47, 54.5)],
  into: [ground(), top("inside", 26, 42, 36, 10), side(26, 42, 36, 20, 10), rect("front", 26, 42, 36, 20), ...ball(49, 9), ...way("M49 20V34", 49, 38, 90)],
  "out of": [ground(62, 6, 92), top("inside", 10, 42, 34, 10), ...ball(32, 38, 8), side(10, 42, 34, 20, 10), rect("front", 10, 42, 34, 20), ...way("M35 26C42 6 72 6 78 46", 79, 52, 82)],
  onto: [ground(), ...box(46, 42, 30, 20), ...ball(16, 54.5), ...way("M18 43C22 14 50 8 61 28", 63, 33, 68)],
  across: [...road(22), ...ball(48, 62), ...way("M48 51V13", 48, 9, -90)],
  along: [...road(16), ...ball(14, 58), ...way("M26 58H80", 84, 58)],
  through: [path("front", "M30 22H66A7 18 0 0 1 66 58H30z"), ["ellipse", "inside", { cx: 30, cy: 40, rx: 7, ry: 18 }], ...ball(10, 40), ...way("M21 40H84", 88, 40)],
  past: [ground(38), ...box(36, 16, 24, 22), ...ball(12, 57), ...way("M24 57H82", 86, 57)],
  over: [ground(62, 4, 92), ...box(34, 42, 24, 20), ...ball(12, 54.5), ...way("M14 43C22 4 74 4 83 48", 84, 53, 82)],
  around: [...box(36, 32, 20, 16), ...way("M16 29C24 6 80 4 82 36C82 68 34 72 20 56", 16, 51, -125), ...ball(13, 39)],
  "from … to": [ground(62, 4, 94), ...box(6, 40, 16, 22, 6), ...box(68, 40, 16, 22, 6), ...ball(37, 54.5), ...way("M48 54.5H62", 65, 54.5)],
  "away from": [ground(62, 8, 92), ...box(10, 36, 24, 26), ...ball(52, 54.5), ...way("M63 54.5H82", 86, 54.5)],
};

const tag = (x: number, y: number, text: string): Shape => ["text", "tag", { x, y, text }];
const big = (x: number, y: number, text: string): Shape => ["text", "big", { x, y, text }];
const circle = (cls: string, cx: number, cy: number, r: number): Shape => ["circle", cls, { cx, cy, r }];
const balls = (r: number, ...at: [number, number][]): Shape[] => at.flatMap(([x, y]) => ball(x, y, r));
const yes = (x: number, y: number): Shape => path("ring", `M${x - 6} ${y}l4.5 5l8 -10`);
const no = (x: number, y: number, r = 4.5): Shape => path("line", `M${x - r} ${y - r}l${2 * r} ${2 * r}M${x + r} ${y - r}l${-2 * r} ${2 * r}`);

// Time
const page = (...content: Shape[]): Shape[] => [rect("front", 22, 10, 52, 54, 4), path("bar", "M22 23V14a4 4 0 0 1 4 -4H70a4 4 0 0 1 4 4V23z"), ...content];
const dots = (y: number): Shape[] => [32, 40, 48, 56, 64].map((x) => circle("event", x, y, 2.4));
// A person pointing at something near or far
const person = (reach: string): Shape[] => [ground(62, 4, 92), circle("front", 13, 27, 6.5), path("line", "M13 34V49L8 62M13 49L18 62"), path("line", "M13 39H24"), gap(reach)];
// Amounts
const crate = (...content: Shape[]): Shape[] => [ground(), top("inside", 20, 30, 46, 10), side(20, 30, 46, 32, 10), rect("front", 20, 30, 46, 32), rect("glass", 20, 30, 46, 32), ...content];
const glass = (x: number, y: number, w: number, height: number, level: number): Shape[] => {
  const edge = (part: number) => (w / 8) * part;
  const bottom = y + height;
  return [
    path("front", `M${x} ${y}L${x + edge(1)} ${bottom}H${x + w - edge(1)}L${x + w} ${y}`),
    ...(level ? [path("bar", `M${x + edge(1 - level)} ${bottom - height * level}L${x + edge(1)} ${bottom - 1}H${x + w - edge(1)}L${x + w - edge(1 - level)} ${bottom - height * level}z`)] : []),
    path("edge", `M${x} ${y}L${x + edge(1)} ${bottom}H${x + w - edge(1)}L${x + w} ${y}`),
  ];
};
// Comparisons: the accent object is the one the sentence is about
const NAMES = ["A", "B", "C"];
const sizes = (...radii: number[]): Shape[] => {
  const step = 92 / radii.length;
  return [ground(52, 4, 92), ...radii.flatMap((r, i) => {
    const x = 2 + step * (i + 0.5);
    return [...(i === radii.length - 1 ? ball(x, 52 - r, r) : [circle("front", x, 52 - r, r)]), tag(x, 66, NAMES[i])];
  })];
};
const prices = (...values: number[]): Shape[] => {
  const step = 92 / values.length;
  const w = values.length === 2 ? 36 : 27;
  return values.flatMap((value, i) => {
    const x = 2 + step * (i + 0.5);
    const last = i === values.length - 1;
    return [path(last ? "soft-line" : "front", `M${x - w / 2} 26L${x} 12L${x + w / 2} 26V50H${x - w / 2}z`), circle("front", x, 21, 2.2), tag(x, 42, `$${value}`), tag(x, 66, NAMES[i])];
  });
};
const star = (x: number, y: number, cls: string): Shape => path(cls, "M" + Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 2.7 : 6;
  const angle = (Math.PI / 5) * i;
  return `${(x + r * Math.sin(angle)).toFixed(1)} ${(y - r * Math.cos(angle)).toFixed(1)}`;
}).join("L") + "z");
const films = (...marks: number[]): Shape[] => marks.flatMap((mark, row) => {
  const y = marks.length === 2 ? 24 + row * 26 : 16 + row * 21;
  return [tag(10, y + 3.5, NAMES[row]), ...[26, 41, 56, 71, 86].map((x, i) => star(x, y, i < mark ? "ball" : "front"))];
});
const change = (...radii: number[]): Shape[] => [
  ...radii.flatMap((r, i) => ball(14 + i * 22, 46 - r, r)),
  ...way("M8 60H82", 86, 60),
];
const week = (days: string): Shape[] => [..."MTWTFSS"].flatMap((name, i) => [
  circle(days[i] === "1" ? "ball" : "front", 9 + i * 13, 30, 5.4), tag(9 + i * 13, 50, name),
]);
// Guesses: the scale on the right shows how sure we are
const sure = (part: number): Shape[] => [rect("front", 82, 10, 9, 52, 4.5), ...(part ? [rect("bar", 82, 62 - 52 * part, 9, 52 * part, 4.5)] : [])];
const house = (windows: string, part: number, ...extra: Shape[]): Shape[] => [
  ground(62, 6, 74), path("front", "M18 34H62V62H18z"), path("top", "M11 34L40 11L69 34z"),
  rect(windows, 24, 41, 12, 12, 1), rect(windows, 44, 41, 12, 12, 1), ...extra, ...sure(part),
];
const cloud = (x: number, y: number): Shape => path("front", `M${x} ${y}h30a7.5 7.5 0 0 0 1 -15a11 11 0 0 0 -20 -5a9 9 0 0 0 -12 7a6.6 6.6 0 0 0 1 13z`);
const sun = (x: number, y: number, r: number): Shape[] => [circle("ball", x, y, r), path("ring", [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
  const [dx, dy] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return `M${(x + dx * (r + 4)).toFixed(1)} ${(y + dy * (r + 4)).toFixed(1)}L${(x + dx * (r + 8)).toFixed(1)} ${(y + dy * (r + 8)).toFixed(1)}`;
}).join(""))];
// Phrasal verbs
const lamp = (on: boolean): Shape[] => [
  ground(), path("line", "M48 62V38M38 62H58"), path(on ? "bar" : "front", "M38 14H58L67 38H29z"), path("edge", "M38 14H58L67 38H29z"),
  ...(on ? [path("ring", "M22 28L14 25M74 28L82 25M24 44L17 50M72 44L79 50")] : []),
];

/** Scenes for questions with a `form`: at/on/in for time, articles, amounts, comparisons, guesses, particles. */
export const SCENES: Record<string, Shape[]> = {
  clock: [circle("front", 48, 36, 28), path("edge", "M48 11V15M48 57V61M23 36H27M69 36H73"), path("ring", "M48 36V18M48 36L40.5 49"), circle("ball", 48, 36, 2.6)],
  day: page(big(48, 50, "Fri")),
  month: page(tag(48, 36, "May"), ...dots(43), ...dots(50), ...dots(57)),
  morning: [path("bar", "M31 54A17 17 0 0 1 65 54z"), path("ring", "M48 31V23M31 37L25 31M65 37L71 31M25 49L17 46M71 49L79 46"), ground(54, 8, 88), path("ground", "M22 62H74")],
  night: [path("bar", "M58 12A24 24 0 1 0 73 49A21 21 0 0 1 58 12z"), star(76, 20, "front"), star(86, 36, "front"), star(18, 16, "front")],
  "in-on-at": [circle("top", 48, 36, 34), circle("front", 48, 46, 23), circle("soft-line", 48, 56, 12), tag(48, 15, "in"), tag(48, 36, "on"), tag(48, 59.5, "at")],

  "near-one": [...person("M26 42L29 46"), ...ball(34, 54.5)],
  "far-one": [...person("M28 40L68 50"), ...ball(80, 54.5)],
  "near-many": [...person("M26 41L32 43"), ...balls(7, [32, 55], [47, 55], [39.5, 42.5])],
  "far-many": [...person("M28 40L60 46"), ...balls(7, [66, 55], [81, 55], [73.5, 42.5])],

  "any-one": [...balls(9, [18, 16], [48, 16], [78, 16]), gap("M24 26L38 46M48 29V41M72 26L58 46"), circle("gap", 48, 56, 10), tag(48, 59.5, "?")],
  "only-one": [ground(62, 4, 94), ...box(6, 42, 16, 20, 6), ...box(68, 42, 16, 20, 6), ...ball(46, 53), circle("ring", 46, 53, 12), ...way("M46 14V28", 46, 34, 90)],
  "first-then": [rect("front", 4, 18, 38, 42, 3), rect("front", 54, 18, 38, 42, 3), ...ball(23, 40, 8), ...ball(73, 40, 8), circle("ring", 73, 40, 13), tag(23, 12, "1"), tag(73, 12, "2")],
  everything: balls(6.5, ...[10, 27, 44, 61].flatMap((y) => [8, 24, 40, 56, 72, 88].map((x): [number, number] => [x, y]))),
  "in-this-box": [circle("front", 8, 55, 6), circle("front", 8, 40, 6), circle("front", 88, 55, 6), circle("front", 88, 40, 6), rect("top", 22, 24, 52, 38, 2), ...balls(7, [34, 52], [48, 52], [62, 52], [41, 39], [55, 39]), rect("ring", 22, 24, 52, 38, 2)],

  "count-balls": [...balls(10, [18, 32], [48, 32], [78, 32]), tag(18, 60, "1"), tag(48, 60, "2"), tag(78, 60, "3")],
  "three-glasses": [...[6, 37, 68].flatMap((x) => glass(x, 16, 22, 30, 0.75)), tag(17, 60, "1"), tag(48, 60, "2"), tag(79, 60, "3")],
  water: [ground(), ...glass(31, 12, 34, 50, 0.85)],
  "empty-glass": [ground(), ...glass(31, 12, 34, 50, 0)],
  "box-empty": crate(),
  "box-one": crate(...ball(43, 54)),
  "box-some": crate(...balls(7, [29, 54], [43, 54], [57, 54])),
  "box-full": crate(...balls(5.6, [27, 55], [38, 55], [49, 55], [60, 55], [27, 44], [38, 44], [49, 44], [60, 44], [32, 33], [43, 33], [54, 33], [38, 22.5], [49, 22.5])),
  "box-question": crate(big(43, 53, "?")),
  "balls-outside": [ground(62, 2, 94), top("inside", 34, 34, 30, 8), side(34, 34, 30, 28, 8), rect("front", 34, 34, 30, 28), rect("glass", 34, 34, 30, 28), ...balls(6.5, [9, 55], [24, 55], [84, 55])],
  "few-ok": [ground(), ...balls(7.5, [26, 54.5], [44, 54.5], [62, 54.5]), yes(48, 22)],
  "few-no": [ground(), ...balls(7.5, [38, 54.5], [58, 54.5]), no(48, 22, 5.5)],
  "little-ok": [ground(), ...glass(22, 18, 32, 44, 0.4), yes(76, 24)],
  "little-no": [ground(), ...glass(22, 18, 32, 44, 0.14), no(76, 24, 5.5)],

  bigger: sizes(8, 19),
  smaller: sizes(19, 8),
  same: sizes(14, 14),
  "much-bigger": sizes(5, 22),
  "a-bit-bigger": sizes(14, 17),
  taller: [ground(52, 4, 92), rect("front", 16, 34, 18, 18), rect("bar", 61, 10, 18, 42), tag(25, 66, "A"), tag(70, 66, "B")],
  "price-more": prices(5, 50),
  "price-less": prices(50, 5),
  "price-same": prices(20, 20),
  "film-better": films(2, 5),
  "film-worse": films(4, 1),
  "film-same": films(3, 3),
  biggest: sizes(7, 11, 15),
  smallest: sizes(15, 11, 6),
  "middle-size": sizes(6, 15, 11),
  "three-same": sizes(11, 11, 11),
  "price-most": prices(5, 20, 50),
  "price-least": prices(50, 20, 5),
  "price-middle": prices(5, 50, 20),
  "price-three-same": prices(20, 20, 20),
  "film-best": films(3, 2, 5),
  "film-worst": films(3, 5, 1),
  "film-middle": films(1, 5, 3),
  "film-three-same": films(4, 4, 4),
  growing: change(3, 6, 9, 12),
  shrinking: change(12, 9, 6, 3),
  steady: change(8, 8, 8, 8),
  "price-rising": [path("front", "M6 62V48H34V34H62V20H90V62z"), tag(20, 44, "$5"), tag(48, 30, "$20"), tag(76, 16, "$50"), ...way("M14 24L34 11", 38, 8, -33)],

  "week-7": week("1111111"),
  "week-6": week("1111110"),
  "week-5": week("1101101"),
  "week-3": week("1010100"),
  "week-1": week("0010000"),
  "week-0": week("0000000"),

  "home-sure": house("bar", 0.92),
  "home-maybe": house("front", 0.5, tag(30, 51, "?"), tag(50, 51, "?")),
  "home-impossible": house("inside", 0, no(40, 24, 4)),
  "home-seen": house("bar", 1, circle("event", 50, 48, 3.6), path("event", "M44.5 53A5.5 5.5 0 0 1 55.5 53z"), yes(41, 26)),
  wet: [ground(56, 6, 74), ["ellipse", "bar", { cx: 28, cy: 57, rx: 15, ry: 4 }], ["ellipse", "bar", { cx: 58, cy: 60, rx: 11, ry: 3.2 }], path("ring", "M28 46V50M22 48L20 51M34 48L36 51"), cloud(24, 34), ...sure(0.92)],
  dry: [ground(58, 6, 74), ...sun(40, 30, 10), ...sure(0)],
  "curtains-closed": [rect("front", 16, 12, 48, 44, 2), path("top", "M18 14H39V54H18zM41 14H62V54H41z"), path("gap", "M24 16V52M56 16V52"), circle("front", 40, 34, 11), big(40, 41, "?"), ...sure(0.5)],
  raining: [cloud(30, 32), path("ring", "M30 40L27 48M42 40L39 48M54 40L51 48M36 51L33 59M48 51L45 59"), ground(66, 12, 72), ...sure(1)],

  "fill-up": [ground(), ...glass(24, 14, 32, 48, 0.94), ...way("M74 58V22", 74, 17, -90)],
  "turn-down": [...[[10, 44], [25, 34], [40, 24], [55, 14]].map(([x, height]) => rect("bar", x, 60 - height, 10, height, 2)), ...way("M80 16V50", 80, 55, 90)],
  "run-out": [ground(), path("front", "M32 22L38 12H56L62 22V62H32z"), path("edge", "M32 22H62"), tag(47, 35, "milk"), path("gap", "M36 42H58M36 49H58M36 56H58"), tag(78, 30, "0")],
  "lamp-off": lamp(false),
  "lamp-on": lamp(true),
  "throw-away": [ground(62, 8, 92), path("front", "M54 30H84L80 62H58z"), path("edge", "M50 30H88M64 37L66 55M74 37L72 55"), ...ball(16, 34), ...way("M20 23C30 6 58 2 67 17", 69, 22, 72)],
  "give-back": [ground(62, 4, 94), circle("front", 14, 30, 6.5), path("line", "M14 37V51L9 62M14 51L19 62M14 42L24 46"), circle("front", 82, 30, 6.5), path("line", "M82 37V51L77 62M82 51L87 62M82 42L72 46"), ...ball(48, 47, 7), ...way("M70 24C62 8 36 8 28 22", 26, 27, 115)],
};

/*
 * Time lines for tenses, 144 x 60. The accent colour is the action the sentence is about: a dot is a whole
 * event, a bar is a process. The dark dot or bar is the other event.
 */
const AXIS = 36;
const line = (now: number): Shape[] => [path("axis", `M6 ${AXIS}H136M132 ${AXIS - 3.5}L137 ${AXIS}L132 ${AXIS + 3.5}`), path("now", `M${now} 27V45`), tag(now, 56, "now")];
const dot = (x: number, cls = "ball"): Shape => ["circle", cls, { cx: x, cy: AXIS, r: 5.5 }];
const bar = (from: number, to: number, cls = "bar", y = AXIS): Shape => rect(cls, from, y - 4, to - from, 8, 4);
const mark = (x: number, text: string): Shape[] => [path("gap", `M${x} 17V${AXIS}`), tag(x, 12, text)];
const span = (from: number, to: number, text: string): Shape[] => [path("gap", `M${from} 26V20H${to}V26`), tag((from + to) / 2, 14, text)];
const link = (from: number, to: number): Shape[] => way(`M${from} 27Q${(from + to) / 2} 2 ${to - 3} 23`, to - 1, 27, 62);

export const TIMELINES: Record<string, Shape[]> = {
  habit: [...[20, 46, 72, 98, 122].map((x) => dot(x)), ...line(72)],
  always: [bar(8, 128), ...line(72)],
  now: [bar(50, 94), ...line(72)],
  past: [...line(108), dot(48)],
  series: [...line(116), dot(22), dot(52), dot(82), tag(22, 24, "1"), tag(52, 24, "2"), tag(82, 24, "3")],
  "past-process": [...line(118), bar(22, 82), ...mark(52, "7:00")],
  parallel: [...line(118), bar(22, 86), bar(22, 86, "event", 22)],
  interrupted: [...line(118), bar(18, 88), dot(62, "event")],
  decision: [...line(44), dot(104), ...link(44, 104), tag(32, 20, "!")],
  intention: [...line(66), dot(26, "event"), dot(110), ...link(26, 110)],
  arrangement: [...line(40), dot(100), rect("front", 86, 5, 28, 20, 2.5), path("now", "M86 11H114"), tag(100, 21.5, "Fri")],
  experience: [rect("soft", 10, 24, 98, 24, 4), ...line(108), dot(28), dot(56), dot(84), tag(28, 19, "?"), tag(56, 19, "?"), tag(84, 19, "?")],
  result: [...line(106), dot(48), ...link(48, 106), ["circle", "ring", { cx: 106, cy: AXIS, r: 6.5 }]],
  length: [...line(110), bar(34, 110), ...span(34, 110, "5 years")],
  start: [...line(110), bar(34, 110), ...mark(34, "2020")],
  "until-now": [...line(110), bar(48, 110), ...span(48, 110, "2 hours")],
  before: [...line(122), dot(36), dot(84, "event"), tag(36, 24, "1"), tag(84, 24, "2")],
  "process-before": [...line(122), bar(20, 76), dot(90, "event"), tag(48, 24, "1"), tag(90, 24, "2")],
  ended: [...line(116), dot(16), dot(34), dot(52), dot(70), path("line", "M86 32l8 8M94 32l-8 8")],
  future: [...line(40), dot(100)],
  "future-process": [...line(30), bar(68, 124), ...mark(96, "8:00")],
  deadline: [...line(28), dot(72), ...mark(108, "Friday")],
  "length-by": [bar(16, 106), ...line(46), ...mark(106, "May")],
  "state-ended": [...line(116), bar(16, 72), path("line", "M84 32l8 8M92 32l-8 8")],
  imminent: [...line(58), dot(76), ...way("M60 24H70", 73, 24)],
  "almost-did": [...line(118), dot(50, "event"), ["circle", "gap", { cx: 76, cy: AXIS, r: 6 }], path("line", "M73 33l6 6M79 33l-6 6"), ...link(50, 76)],
  "before-future": [...line(30), dot(68), dot(106, "event"), tag(68, 24, "1"), tag(106, 24, "2")],
  "future-from-past": [...line(120), dot(34, "event"), dot(88), ...link(34, 88)],
  "plan-failed": [...line(120), dot(34, "event"), ["circle", "gap", { cx: 88, cy: AXIS, r: 6 }], path("line", "M85 33l6 6M91 33l-6 6"), ...link(34, 88)],
};
