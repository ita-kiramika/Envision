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

/** Things people commonly have in a room photo, with standard heights in inches. */
export const REFERENCE_OBJECTS: { label: string; inches: number }[] = [
  { label: 'Light switch cover', inches: 4.5 },
  { label: 'Outlet cover', inches: 4.5 },
  { label: 'Door (floor to top)', inches: 80 },
  { label: 'Kitchen counter (floor to top)', inches: 36 },
  { label: 'Dining table (floor to top)', inches: 30 },
  { label: 'Letter paper (long side)', inches: 11 },
  { label: 'Wine bottle', inches: 12 },
];

/** Lines the customer has told us the size of. */
export const labeled = (cals: Calibration[]) => cals.filter((c) => c.inches > 0);

/** A tabletop piece that lies flat (a platter): far wider than it is tall. */
export const isFlat = (p: { kind?: string; heightIn: number; widthIn?: number; depthIn?: number }) =>
  p.kind !== 'wall' && Math.max(p.widthIn ?? 0, p.depthIn ?? 0) >= 4 * p.heightIn;

/**
 * On-screen size of a piece. Most pieces are sized by their height. A flat piece's photo
 * shows its face, so its longest side is matched to its longest real dimension instead.
 */
export function pieceSizePx(
  p: { kind?: string; heightIn: number; widthIn?: number; depthIn?: number },
  aspect: number,
  y: number,
  cals: Calibration[],
  nudgePct = 0,
): { w: number; h: number } | null {
  const ppi = ppiAt(y, cals);
  if (ppi == null) return null;
  const k = ppi * (1 + nudgePct / 100);
  if (isFlat(p)) {
    const longest = Math.max(p.widthIn ?? 0, p.depthIn ?? 0) * k;
    return aspect >= 1 ? { w: longest, h: longest / aspect } : { h: longest, w: longest * aspect };
  }
  const h = p.heightIn * k;
  return { w: h * aspect, h };
}
