/*
 * Line drawings for grammar topics: a ball in the theme's accent colour and a few simple objects.
 * Colours come from CSS (.ew-pic-*), so the drawings follow the light and dark themes.
 */

export type Shape = [tag: "path" | "circle" | "rect" | "ellipse", cls: string, attrs: Record<string, string | number>];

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
