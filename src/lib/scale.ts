import type { Calibration } from './types';

/** Pixels per inch represented by one calibration line, anchored at its lower end. */
export function calibrationPpi(c: Calibration): number {
  const len = Math.hypot(c.x2 - c.x1, c.y2 - c.y1);
  return c.inches > 0 ? len / c.inches : 0;
}

/** The y (image px) where a calibration line sits: its lower end, i.e. the surface. */
export function calibrationBaseY(c: Calibration): number {
  return Math.max(c.y1, c.y2);
}

/**
 * Pixels-per-inch at a given base y.
 * - One calibration: constant scale.
 * - Two calibrations at different depths: linear in y (objects lower in the
 *   frame are usually closer to the camera), clamped so dragging a piece to the
 *   ceiling or floor can't blow the size up or shrink it to nothing.
 */
export function ppiAt(y: number, cals: Calibration[]): number | null {
  const valid = cals.filter((c) => calibrationPpi(c) > 0);
  if (valid.length === 0) return null;
  if (valid.length === 1) return calibrationPpi(valid[0]);

  const [a, b] = valid
    .map((c) => ({ y: calibrationBaseY(c), p: calibrationPpi(c) }))
    .sort((m, n) => m.y - n.y);
  if (Math.abs(b.y - a.y) < 1) return (a.p + b.p) / 2;

  const t = (y - a.y) / (b.y - a.y);
  const raw = a.p + (b.p - a.p) * t;
  const lo = Math.min(a.p, b.p) * 0.8;
  const hi = Math.max(a.p, b.p) * 1.2;
  return Math.min(hi, Math.max(lo, raw));
}

/** On-screen height in image px for a piece whose base sits at y. */
export function pieceHeightPx(heightIn: number, y: number, cals: Calibration[], nudgePct = 0): number | null {
  const p = ppiAt(y, cals);
  return p == null ? null : heightIn * p * (1 + nudgePct / 100);
}

/**
 * Things people commonly have in a room photo, with standard heights in inches.
 * Big things first: a slip of a few pixels matters far less on a door than on a light switch.
 */
export const REFERENCE_OBJECTS: { label: string; short: string; inches: number; best?: boolean; upright?: boolean }[] = [
  { label: 'Door (floor to top)', short: 'door', inches: 80, best: true, upright: true },
  { label: 'Kitchen counter (floor to top)', short: 'counter', inches: 36, best: true, upright: true },
  { label: 'Dining table (floor to top)', short: 'table', inches: 30, best: true, upright: true },
  { label: 'Light switch cover', short: 'light switch cover', inches: 4.5, upright: true },
  { label: 'Outlet cover', short: 'outlet cover', inches: 4.5, upright: true },
  { label: 'Letter paper (long side)', short: 'sheet of paper', inches: 11 },
  { label: 'Wine bottle', short: 'wine bottle', inches: 12, upright: true },
];

const about = (inches: number) => (inches < 36 ? `${Math.round(inches)} inches` : `${Math.round(inches / 12)} feet`);

/**
 * Plain warnings when a measurement looks off. Each names its line ("Line 2 ...").
 * - The line is short on the photo, so a small slip changes every size a lot.
 * - A height runs sideways.
 * - The photo would be very small or very large top to bottom where the line sits.
 * - Two lines at the same distance disagree.
 */
export function scaleWarnings(cals: Calibration[], room: { width: number; height: number }): string[] {
  const out: string[] = [];
  const big = Math.max(room.width, room.height);
  cals.forEach((c, i) => {
    if (!(c.inches > 0)) return;
    const n = i + 1;
    const dx = Math.abs(c.x2 - c.x1), dy = Math.abs(c.y2 - c.y1);
    const len = Math.hypot(dx, dy);
    const preset = REFERENCE_OBJECTS.find((r) => r.label === c.label);
    if (preset?.upright && dx > dy * 1.5) {
      out.push(`Line ${n} runs sideways. Measure a height from the very top to the very bottom.`);
      return;
    }
    const tall = room.height / calibrationPpi(c);
    if (tall < 18) out.push(`Line ${n} makes your photo only about ${about(tall)} tall where it sits. Check the height you picked.`);
    else if (tall > 30 * 12)
      out.push(`Line ${n} makes your photo about ${about(tall)} tall where it sits, more than most rooms. Check the height, and that the line runs end to end.`);
    else if (len < 0.06 * big)
      out.push(`Line ${n} is short on the photo, so a small slip changes every size. A door or table gives truer sizes.`);
  });
  const ls = labeled(cals);
  if (ls.length === 2) {
    const [a, b] = ls;
    const r = calibrationPpi(a) / calibrationPpi(b);
    const near = Math.abs(calibrationBaseY(a) - calibrationBaseY(b)) < 0.15 * Math.max(calibrationBaseY(a), calibrationBaseY(b));
    if (near && (r > 1.6 || r < 1 / 1.6)) out.push('Your two lines disagree a lot for things at the same distance. Check that each height is right.');
  }
  return out;
}

/** Lines the customer has told us the size of. */
export const labeled = (cals: Calibration[]) => cals.filter((c) => c.inches > 0);

/** A tabletop piece that lies flat (a platter): far wider than it is tall. */
export const isFlat = (p: { kind?: string; heightIn: number; widthIn?: number; depthIn?: number }) =>
  p.kind !== 'wall' && Math.max(p.widthIn ?? 0, p.depthIn ?? 0) >= 4 * p.heightIn;

type Sized = { kind?: string; heightIn: number; widthIn?: number; depthIn?: number; sizeSure?: boolean };

/** How the listed size was matched to the cutout. */
export type SizeRule = 'height' | 'flat' | 'turned' | 'capped';

export interface RealSize {
  /** Inches across and up, as the piece shows in its cutout. */
  w: number;
  h: number;
  rule: SizeRule;
  /** How far the cutout's shape is from the listed size, as a ratio (1 = perfect). */
  mismatch: number;
}

const ln = Math.log;

/**
 * The real size, in inches, of what the cutout shows.
 *
 * Listings often give numbers in no fixed order ("11 x 2" for a fish that is 11 long),
 * so the cutout's shape decides which listed number runs across and which runs up.
 * We keep the listed height unless another pairing fits the cutout far better, and always
 * keep it when the listing labels it or Kiramika confirmed it. When we are guessing and know
 * two or more numbers, nothing is shown bigger than the largest one.
 */
export function realSize(p: Sized, aspect: number): RealSize {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 0.6;
  const all = [p.heightIn, p.widthIn ?? 0, p.depthIn ?? 0].filter((n) => n > 0);
  const maxDim = Math.max(...all, p.heightIn);
  const cap = (w: number, h: number, rule: SizeRule, mismatch: number): RealSize => {
    if (p.sizeSure || all.length < 2) return { w, h, rule, mismatch };
    const lim = maxDim * 1.05;
    const over = Math.max(w, h) / lim;
    return over > 1 ? { w: w / over, h: h / over, rule: 'capped', mismatch } : { w, h, rule, mismatch };
  };

  if (isFlat(p)) {
    const longest = Math.max(p.widthIn ?? 0, p.depthIn ?? 0);
    return a >= 1 ? { w: longest, h: longest / a, rule: 'flat', mismatch: 1 } : { h: longest, w: longest * a, rule: 'flat', mismatch: 1 };
  }

  // Which numbers could be the ones we see? A wall piece shows its first two (the third is
  // its thickness); an object could be photographed from any side.
  const dims = p.kind === 'wall' ? [p.heightIn, p.widthIn ?? 0].filter((n) => n > 0) : all;
  const err = (up: number, across: number) => Math.abs(ln(across / up) - ln(a));

  let storedErr = Infinity;
  for (let j = 0; j < dims.length; j++) if (j !== 0) storedErr = Math.min(storedErr, err(dims[0], dims[j]));
  if (dims.length < 2) storedErr = 0;

  let best = { up: dims[0], across: 0, e: storedErr };
  for (let i = 1; i < dims.length; i++)
    for (let j = 0; j < dims.length; j++) {
      if (i === j) continue;
      const e = err(dims[i], dims[j]);
      if (e < best.e) best = { up: dims[i], across: dims[j], e };
    }

  // Switch only when the other way round is clearly better: by half again for a framed wall
  // piece, by double for an object (a stray prop in its cutout can change its shape).
  const margin = ln(p.kind === 'wall' ? 1.5 : 2);
  if (!p.sizeSure && best.across > 0 && best.e < storedErr - margin) {
    const w = best.across >= best.up ? best.across : best.up * a;
    const h = best.across >= best.up ? best.across / a : best.up;
    return cap(w, h, 'turned', Math.exp(best.e));
  }
  const h = p.heightIn;
  return cap(h * a, h, 'height', Math.exp(storedErr));
}

/**
 * On-screen size of a piece, in image px, for a piece whose base sits at y.
 * See realSize for how the listed numbers are matched to the cutout.
 */
export function pieceSizePx(
  p: Sized,
  aspect: number,
  y: number,
  cals: Calibration[],
  nudgePct = 0,
  /** Pixels per inch from the depth map at the piece's spot, when there is one (see depth.ts). */
  depthPpi?: number | null,
): { w: number; h: number } | null {
  const ppi = depthPpi ?? ppiAt(y, cals);
  if (ppi == null) return null;
  const k = ppi * (1 + nudgePct / 100);
  const r = realSize(p, aspect);
  return { w: r.w * k, h: r.h * k };
}

const inch = (n: number) => `${Math.round(n * 4) / 4}"`;

/** Short size line for the pieces list, matching how the piece will be shown. */
export function sizeLabel(p: Sized, aspect?: number): string {
  if (isFlat(p)) return `${inch(Math.max(p.widthIn ?? 0, p.depthIn ?? 0))} long, lies flat`;
  if (!aspect) return `${inch(p.heightIn)} ${p.kind === 'wall' ? 'high' : 'tall'}`;
  const r = realSize(p, aspect);
  if (r.rule === 'height') return `${inch(r.h)} ${p.kind === 'wall' ? 'high' : 'tall'}`;
  return r.w >= r.h ? `${inch(r.w)} wide` : `${inch(r.h)} ${p.kind === 'wall' ? 'high' : 'tall'}`;
}
