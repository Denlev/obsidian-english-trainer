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

/*
 * Time lines for tenses, 144 x 60. The accent colour is the action the sentence is about: a dot is a whole
 * event, a bar is a process. The dark dot or bar is the other event.
 */
const AXIS = 36;
const tag = (x: number, y: number, text: string): Shape => ["text", "tag", { x, y, text }];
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
};
