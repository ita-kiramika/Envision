import type { Placed, Product } from './types';
import { realSize } from './scale';
import { wallColumns, type View } from './perspective';

/**
 * Thames Workshop floating frames for canvas and panel pieces.
 * Prices are from Thames Workshop's float frame price list (Dec 2026). Each size is the largest
 * canvas that frame fits; a piece is priced at the smallest size that holds it either way up.
 */
export type Wood = 'pine' | 'cherry' | 'maple' | 'walnut';

/** gap: the inside of the frame seen in the space around the canvas, a shaded tone of the same wood. */
export const WOODS: { id: Wood; name: string; face: string; edge: string; gap: string }[] = [
  { id: 'pine', name: 'Pine', face: '#dcbf8f', edge: '#b9965f', gap: '#c7a672' },
  { id: 'cherry', name: 'Cherry', face: '#9c5b3b', edge: '#6f3b23', gap: '#81482d' },
  { id: 'maple', name: 'Maple', face: '#e6d3ab', edge: '#c4ab7c', gap: '#d2bb8f' },
  { id: 'walnut', name: 'Walnut', face: '#5e4030', edge: '#3b271c', gap: '#493124' },
];

export const DEFAULT_WOOD: Wood = 'maple';

export const TIERS: { w: number; h: number; price: Record<Wood, number> }[] = [
  { w: 12, h: 12, price: { pine: 130, cherry: 142, maple: 165, walnut: 262 } },
  { w: 14, h: 16, price: { pine: 130, cherry: 174, maple: 201, walnut: 321 } },
  { w: 18, h: 18, price: { pine: 148, cherry: 205, maple: 238, walnut: 381 } },
  { w: 20, h: 24, price: { pine: 178, cherry: 248, maple: 287, walnut: 460 } },
  { w: 24, h: 24, price: { pine: 193, cherry: 269, maple: 312, walnut: 499 } },
];

/**
 * Estimates until Thames confirms its profile: the gap between canvas and frame, and the
 * width of the frame's face seen from the front. Together they add ADD_IN to each side's length.
 */
export const GAP_IN = 0.25;
export const FACE_IN = 0.5;
export const ADD_IN = 2 * (GAP_IN + FACE_IN);

const fits = (w: number, h: number, t: { w: number; h: number }) =>
  (w <= t.w + 0.01 && h <= t.h + 0.01) || (w <= t.h + 0.01 && h <= t.w + 0.01);

export function frameTier(wIn: number, hIn: number) {
  if (!(wIn > 0 && hIn > 0)) return null;
  return TIERS.find((t) => fits(wIn, hIn, t)) ?? null;
}

export function framePrice(wIn: number, hIn: number, wood: Wood): number | null {
  return frameTier(wIn, hIn)?.price[wood] ?? null;
}

export function framedSize(wIn: number, hIn: number) {
  return { w: wIn + ADD_IN, h: hIn + ADD_IN };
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

const num = (n: number) => String(Math.round(n * 4) / 4);
/** Height x width, the way the listings give sizes. */
export const dims = (s: { w: number; h: number }) => `${num(s.h)} x ${num(s.w)}"`;

/** "Adds 1.5" each way: 20 x 16" becomes 21.5 x 17.5"" */
export function frameWords(p: Product, aspect?: number) {
  const s = canvasInches(p, aspect);
  return `Adds ${num(ADD_IN)}" each way: ${dims(s)} becomes ${dims(framedSize(s.w, s.h))}`;
}

/** Price of the frame on a placed piece, if it has one. */
export function placedFramePrice(pl: Placed, p: Product | undefined, aspect?: number): number | null {
  if (!pl.frame || !p || !canFloat(p, aspect)) return null;
  const s = canvasInches(p, aspect);
  return framePrice(s.w, s.h, pl.frame);
}

type Pt = [number, number];

/**
 * Outlines to draw the frame on the photo: the wood's outer edge and the dark gap around the
 * canvas, in image px. w and h are the canvas as drawn; pxPerIn is its scale.
 */
export function frameOutlines(view: View, cx: number, cy: number, w: number, h: number, pxPerIn: number, angle?: number) {
  const g = GAP_IN * pxPerIn;
  const f = (GAP_IN + FACE_IN) * pxPerIn;
  const ring = (d: number): Pt[] => {
    const W = w + 2 * d;
    const H = h + 2 * d;
    if (!angle) return [[cx - W / 2, cy - H / 2], [cx + W / 2, cy - H / 2], [cx + W / 2, cy + H / 2], [cx - W / 2, cy + H / 2]];
    const cols = wallColumns(view, cx, cy, W, H, angle, 8);
    return [...cols.map((c): Pt => [c.x, c.top]), ...[...cols].reverse().map((c): Pt => [c.x, c.bottom])];
  };
  return { outer: ring(f), gap: ring(g), extra: 2 * f };
}

export const pointsAttr = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

export function wood(id: Wood) {
  return WOODS.find((x) => x.id === id) ?? WOODS[0];
}

