import type { Placed, Product } from './types';
import { realSize } from './scale';
import { wallColumns, type View } from './perspective';

/**
 * Thames Workshop floating frames for canvas and panel pieces.
 * Prices are from Thames Workshop's float frame price list (Dec 2026). Each size is the largest
 * canvas that frame fits; a piece is priced at the smallest size that holds it either way up.
 */
export type Wood = 'pine' | 'cherry' | 'maple' | 'walnut';

/**
 * gap: the inside of the frame seen in the space around the canvas, a shaded tone of the same wood.
 * grain: the darker lines of the wood's grain drawn along each side.
 */
export const WOODS: { id: Wood; name: string; face: string; edge: string; gap: string; grain: string }[] = [
  { id: 'pine', name: 'Pine', face: '#dcbf8f', edge: '#b9965f', gap: '#c7a672', grain: '#a87a40' },
  { id: 'cherry', name: 'Cherry', face: '#9c5b3b', edge: '#6f3b23', gap: '#81482d', grain: '#5c2a14' },
  { id: 'maple', name: 'Maple', face: '#e6d3ab', edge: '#c4ab7c', gap: '#d2bb8f', grain: '#b79763' },
  { id: 'walnut', name: 'Walnut', face: '#5e4030', edge: '#3b271c', gap: '#493124', grain: '#2a1810' },
];

export const DEFAULT_WOOD: Wood = 'maple';

export const TIERS: { w: number; h: number; price: Record<Wood, number> }[] = [
  { w: 12, h: 12, price: { pine: 130, cherry: 142, maple: 165, walnut: 262 } },
  { w: 14, h: 16, price: { pine: 130, cherry: 174, maple: 201, walnut: 321 } },
  { w: 18, h: 18, price: { pine: 148, cherry: 205, maple: 238, walnut: 381 } },
  { w: 20, h: 24, price: { pine: 178, cherry: 248, maple: 287, walnut: 460 } },
  { w: 24, h: 24, price: { pine: 193, cherry: 269, maple: 312, walnut: 499 } },
];

/** Thames Workshop's frames are 3/8" thick: the frame's face seen from the front. */
export const FACE_IN = 0.375;

/** The float: the space Thames leaves between the frame and the artwork, on every side. */
export const FLOATS: { in: number; label: string }[] = [
  { in: 0.125, label: '1/8"' },
  { in: 2, label: '2"' },
];
export const DEFAULT_FLOAT = FLOATS[0].in;

export const THAMES_URL = 'https://www.thamesworkshop.com/';

/** How much the frame adds to each side's length, for a float. */
export const addIn = (float = DEFAULT_FLOAT) => 2 * (float + FACE_IN);

/** A float saved before the options changed goes to the nearest option (Dec 18: a 3" save becomes 2", a 3/8" save becomes 1/8"). */
export function knownFloat(float?: number) {
  if (float == null) return undefined;
  return FLOATS.reduce((best, f) => (Math.abs(f.in - float) < Math.abs(best - float) ? f.in : best), FLOATS[0].in);
}

export function floatLabel(float = DEFAULT_FLOAT) {
  return FLOATS.find((f) => f.in === float)?.label ?? `${float}"`;
}

const fits = (w: number, h: number, t: { w: number; h: number }) =>
  (w <= t.w + 0.01 && h <= t.h + 0.01) || (w <= t.h + 0.01 && h <= t.w + 0.01);

export function frameTier(wIn: number, hIn: number) {
  if (!(wIn > 0 && hIn > 0)) return null;
  return TIERS.find((t) => fits(wIn, hIn, t)) ?? null;
}

export function framePrice(wIn: number, hIn: number, wood: Wood): number | null {
  return frameTier(wIn, hIn)?.price[wood] ?? null;
}

export function framedSize(wIn: number, hIn: number, float = DEFAULT_FLOAT) {
  return { w: wIn + addIn(float), h: hIn + addIn(float) };
}

/** The piece's size in inches as Envision draws it. */
export function pieceInches(p: Product, aspect?: number) {
  const r = realSize(p, aspect ?? p.aspect ?? 0.6);
  return { w: r.w, h: r.h };
}

/** The canvas size the frame is made for: the listed height x width, else the drawn size. */
export function canvasInches(p: Product, aspect?: number) {
  if (p.heightIn > 0 && (p.widthIn ?? 0) > 0) return { w: p.widthIn!, h: p.heightIn };
  return pieceInches(p, aspect);
}

/** Whether this piece offers a floating frame. */
export function canFloat(p: Product | undefined, aspect?: number): boolean {
  if (!p || !p.floatFrame || p.kind !== 'wall') return false;
  const s = canvasInches(p, aspect);
  return frameTier(s.w, s.h) != null;
}

export function woodName(w: Wood) {
  return WOODS.find((x) => x.id === w)?.name ?? w;
}

/** Inches to the nearest 1/8, written the way framers write them: 21 1/4, 3/4. */
export const num = (n: number) => {
  const e = Math.round(n * 8);
  const whole = Math.floor(e / 8);
  let top = e % 8;
  if (!top) return String(whole);
  let bottom = 8;
  while (top % 2 === 0) { top /= 2; bottom /= 2; }
  return `${whole ? `${whole} ` : ''}${top}/${bottom}`;
};
/** Height x width, the way the listings give sizes. */
export const dims = (s: { w: number; h: number }) => `${num(s.h)} x ${num(s.w)}"`;

/** "Adds 1" each way: 20 x 16" becomes 21 x 17"" */
export function frameWords(p: Product, aspect?: number, float = DEFAULT_FLOAT) {
  const s = canvasInches(p, aspect);
  return `Adds ${num(addIn(float))}" each way: ${dims(s)} becomes ${dims(framedSize(s.w, s.h, float))}`;
}

/** Price of the frame on a placed piece, if it has one. */
export function placedFramePrice(pl: Placed, p: Product | undefined, aspect?: number): number | null {
  if (!pl.frame || !p || !canFloat(p, aspect)) return null;
  const s = canvasInches(p, aspect);
  return framePrice(s.w, s.h, pl.frame);
}

export type Pt = [number, number];

/**
 * Outlines to draw the frame on the photo: the wood's outer edge and the dark gap around the
 * canvas, in image px. w and h are the canvas as drawn; pxPerIn is its scale.
 */
/** Outlines d inches (as px) outside the piece on every side, following the wall's angle. */
/** d is the distance out from the piece on the left and right; dy on the top and bottom (defaults to d). */
export function wallRing(view: View, cx: number, cy: number, w: number, h: number, d: number, angle?: number, dy = d): Pt[] {
  const W = w + 2 * d;
  const H = h + 2 * dy;
  if (!angle) return [[cx - W / 2, cy - H / 2], [cx + W / 2, cy - H / 2], [cx + W / 2, cy + H / 2], [cx - W / 2, cy + H / 2]];
  const cols = wallColumns(view, cx, cy, W, H, angle, 8);
  return [...cols.map((c): Pt => [c.x, c.top]), ...[...cols].reverse().map((c): Pt => [c.x, c.bottom])];
}

export function frameOutlines(view: View, cx: number, cy: number, w: number, h: number, pxPerIn: number, angle?: number, float = DEFAULT_FLOAT) {
  const g = float * pxPerIn;
  const f = (float + FACE_IN) * pxPerIn;
  return { outer: wallRing(view, cx, cy, w, h, f, angle), gap: wallRing(view, cx, cy, w, h, g, angle), extra: 2 * f };
}

export const pointsAttr = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

export function wood(id: Wood) {
  return WOODS.find((x) => x.id === id) ?? WOODS[0];
}


/** A small seeded random generator, so a frame's grain stays the same every time it is drawn. */
function seeded(seed: string) {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A point a fraction u along a chain of points, by equal steps per segment. */
function along(chain: Pt[], u: number): Pt {
  const n = chain.length - 1;
  const x = Math.min(Math.max(u, 0), 1) * n;
  const i = Math.min(Math.floor(x), n - 1);
  return lerp(chain[i], chain[i + 1], x - i);
}

/** Light falls from above, so the top of the frame is lightest and the bottom darkest. */
const SIDE_SHADE = [
  { color: '#ffffff', opacity: 0.1 },
  { color: '#000000', opacity: 0.07 },
  { color: '#000000', opacity: 0.14 },
  { color: '#ffffff', opacity: 0.04 },
];

export type GrainLine = { pts: Pt[]; width: number; opacity: number };

/**
 * The wood grain on the frame's face: for each of the four sides, its shaded area and a few
 * wavy lines running along it, mitred at the corners like a real frame. Works for straight and
 * angled walls, since it follows the same outlines. Widths are in image px.
 */
/** Index chains for the four sides of a ring outline: top, right, bottom, left. */
export function sideIndex(n: number) {
  return [
    Array.from({ length: n }, (_, i) => i),
    [n - 1, n],
    Array.from({ length: n }, (_, i) => n + i),
    [2 * n - 1, 0],
  ];
}

/** The four side bands between an outer and an inner outline, each as a polygon. */
export function ringSides(outer: Pt[], inner: Pt[]): Pt[][] {
  return sideIndex(outer.length / 2).map((ix) => [...ix.map((i) => outer[i]), ...[...ix].reverse().map((i) => inner[i])]);
}

/** The same side band, but only part of the way in: from fraction t0 to t1 of the way from outer to inner. */
export function ringBand(outer: Pt[], inner: Pt[], side: number, t0: number, t1: number): Pt[] {
  const ix = sideIndex(outer.length / 2)[side];
  const at = (i: number, t: number) => lerp(outer[i], inner[i], t);
  return [...ix.map((i) => at(i, t0)), ...[...ix].reverse().map((i) => at(i, t1))];
}

export function frameGrain(outer: Pt[], gap: Pt[], pxPerIn: number, seed: string) {
  const n = outer.length / 2;
  const idx = [
    Array.from({ length: n }, (_, i) => i), // top
    [n - 1, n], // right
    Array.from({ length: n }, (_, i) => n + i), // bottom
    [2 * n - 1, 0], // left
  ];
  const rnd = seeded(seed);
  const sides = idx.map((ix, k) => ({
    pts: [...ix.map((i) => outer[i]), ...[...ix].reverse().map((i) => gap[i])],
    ...SIDE_SHADE[k],
  }));
  const lines: GrainLine[] = [];
  const STEPS = 28;
  for (const ix of idx) {
    const o = ix.map((i) => outer[i]);
    const g = ix.map((i) => gap[i]);
    const count = 7 + Math.floor(rnd() * 3);
    for (let j = 0; j < count; j++) {
      const t0 = (j + 0.5 + (rnd() - 0.5) * 0.6) / count;
      const a1 = 0.02 + rnd() * 0.05;
      const f1 = 0.6 + rnd() * 2.2;
      const p1 = rnd();
      const a2 = rnd() * 0.02;
      const f2 = 3 + rnd() * 5;
      const p2 = rnd();
      // Grain lines run the full side but may start and stop short, like real figure.
      const u0 = rnd() < 0.35 ? rnd() * 0.4 : 0;
      const u1 = rnd() < 0.35 ? 0.6 + rnd() * 0.4 : 1;
      const pts: Pt[] = [];
      for (let s = 0; s <= STEPS; s++) {
        const u = u0 + ((u1 - u0) * s) / STEPS;
        const t = t0 + a1 * Math.sin(2 * Math.PI * (f1 * u + p1)) + a2 * Math.sin(2 * Math.PI * (f2 * u + p2));
        pts.push(lerp(along(o, u), along(g, u), Math.min(Math.max(t, 0.04), 0.96)));
      }
      lines.push({ pts, width: pxPerIn * (0.012 + rnd() * 0.03), opacity: 0.25 + rnd() * 0.4 });
    }
  }
  /** The mitre joints, from each outer corner to the matching inner corner. */
  const miters = [0, n - 1, n, 2 * n - 1].map((i): [Pt, Pt] => [outer[i], gap[i]]);
  return { sides, lines, miters };
}

/**
 * Grain for the wood panel behind the piece inside a Thames frame: one board, so the figure runs
 * straight across from side to side, finer and fainter than on the frame so the two read apart.
 * The piece is drawn on top, so lines under it never show.
 */
export function backingGrain(gap: Pt[], pxPerIn: number, seed: string): GrainLine[] {
  const n = gap.length / 2;
  const top = gap.slice(0, n);
  const bottom = Array.from({ length: n }, (_, i) => gap[2 * n - 1 - i]);
  const hIn = Math.hypot(bottom[0][0] - top[0][0], bottom[0][1] - top[0][1]) / pxPerIn;
  const rnd = seeded(`${seed}-back`);
  const count = Math.max(5, Math.round(hIn / 0.4));
  const STEPS = 40;
  const lines: GrainLine[] = [];
  for (let j = 0; j < count; j++) {
    const t0 = (j + 0.5 + (rnd() - 0.5) * 0.7) / count;
    const a1 = (0.004 + rnd() * 0.012) * Math.min(1, 8 / hIn);
    const f1 = 0.5 + rnd() * 1.8;
    const p1 = rnd();
    const a2 = rnd() * 0.004;
    const f2 = 3 + rnd() * 5;
    const p2 = rnd();
    const u0 = rnd() < 0.3 ? rnd() * 0.5 : 0;
    const u1 = rnd() < 0.3 ? 0.5 + rnd() * 0.5 : 1;
    const pts: Pt[] = [];
    for (let s = 0; s <= STEPS; s++) {
      const u = u0 + ((u1 - u0) * s) / STEPS;
      const t = t0 + a1 * Math.sin(2 * Math.PI * (f1 * u + p1)) + a2 * Math.sin(2 * Math.PI * (f2 * u + p2));
      pts.push(lerp(along(top, u), along(bottom, u), Math.min(Math.max(t, 0.01), 0.99)));
    }
    lines.push({ pts, width: pxPerIn * (0.012 + rnd() * 0.022), opacity: 0.28 + rnd() * 0.34 });
  }
  return lines;
}
