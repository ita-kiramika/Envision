import type { Calibration } from './types';
import { calibrationPpi, labeled } from './scale';

/**
 * How far each part of the room photo is from the camera, from the photo tool's depth model.
 * Values are relative inverse depth ("disparity"): bigger = closer, up to an unknown scale and
 * shift. The customer's own measurement settles the scale; the shift is settled by a second
 * measurement when there is one, and otherwise by SHIFT below.
 */
export interface DepthMap {
  w: number;
  h: number;
  d: Float32Array;
  lo: number;
  hi: number;
  /** Size of the photo the map was made from, in px. */
  photoW: number;
  photoH: number;
}

/**
 * With one measurement, where true disparity's zero sits below the farthest point, as a share of
 * the map's range. 0.15 means the farthest thing in the photo is about 1/7 as "close" as the
 * nearest, which suits a room photo (about 0.7 m to 5 m).
 */
export const SHIFT = 0.7; // fitted on a test room: true 1/distance matched (d - lo + 0.7*range)
/** Never shrink or grow a piece more than this against the measured scale. */
const MIN_RATIO = 0.4;
const MAX_RATIO = 2.5;

/** Read the photo tool's binary map: width, height (uint32), min, max (float32), then uint16 values. */
export function unpackDepth(buf: ArrayBuffer, photoW: number, photoH: number): DepthMap {
  const v = new DataView(buf);
  const w = v.getUint32(0, true);
  const h = v.getUint32(4, true);
  const lo = v.getFloat32(8, true);
  const hi = v.getFloat32(12, true);
  if (!(w > 0 && h > 0) || buf.byteLength < 16 + w * h * 2) throw new Error('bad depth map');
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = lo + (v.getUint16(16 + i * 2, true) / 65535) * (hi - lo);
  return { w, h, d, lo, hi, photoW, photoH };
}

/** Depth at a photo point: the median of a small patch, so one stray pixel or an edge doesn't decide. */
export function depthAt(m: DepthMap, x: number, y: number, r = 1): number {
  const cx = Math.round((x / m.photoW) * m.w - 0.5);
  const cy = Math.round((y / m.photoH) * m.h - 0.5);
  const vals: number[] = [];
  for (let j = cy - r; j <= cy + r; j++)
    for (let i = cx - r; i <= cx + r; i++) {
      const ii = Math.min(m.w - 1, Math.max(0, i));
      const jj = Math.min(m.h - 1, Math.max(0, j));
      vals.push(m.d[jj * m.w + ii]);
    }
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1];
}

const mid = (c: Calibration) => ({ x: (c.x1 + c.x2) / 2, y: (c.y1 + c.y2) / 2 });
const len = (c: Calibration) => Math.hypot(c.x2 - c.x1, c.y2 - c.y1);

/**
 * Pixels per inch at (x, y), from the depth map and the customer's measurement(s).
 * Size on the photo goes with inverse distance, so ppi follows true disparity.
 * - Two or more measurements at different distances: fit ppi = a * depth + b, which settles the
 *   model's unknown shift.
 * - Otherwise: scale from the longest line, with the shift guessed by SHIFT.
 * Returns null when there's no measurement or the map can't help.
 */
export function depthPpi(x: number, y: number, cals: Calibration[], m: DepthMap): number | null {
  const valid = cals.filter((c) => calibrationPpi(c) > 0);
  if (valid.length === 0) return null;
  const range = m.hi - m.lo;
  if (!(range > 0)) return null;
  const pts = valid.map((c) => ({ d: depthAt(m, mid(c).x, mid(c).y), p: calibrationPpi(c), l: len(c) }));
  const ps = pts.map((q) => q.p);
  const lo = Math.min(...ps) * MIN_RATIO;
  const hi = Math.max(...ps) * MAX_RATIO;
  const clamp = (v: number) => Math.min(hi, Math.max(lo, v));
  const here = depthAt(m, x, y);

  const ds = pts.map((q) => q.d);
  if (pts.length >= 2 && Math.max(...ds) - Math.min(...ds) > 0.08 * range) {
    const n = pts.length;
    const md = ds.reduce((s, v) => s + v, 0) / n;
    const mp = ps.reduce((s, v) => s + v, 0) / n;
    let sxy = 0;
    let sxx = 0;
    pts.forEach((q) => {
      sxy += (q.d - md) * (q.p - mp);
      sxx += (q.d - md) ** 2;
    });
    const a = sxy / sxx;
    const b = mp - a * md;
    // Closer must mean bigger, and the farthest point must still have a size.
    if (a > 0 && a * m.lo + b > 0) return clamp(a * here + b);
  }

  const ref = pts.reduce((best, q) => (q.l > best.l ? q : best));
  const D = (v: number) => v - m.lo + SHIFT * range;
  return clamp((ref.p * D(here)) / D(ref.d));
}

/** The depth-based ppi for a placed piece, or undefined to use the usual sizing. */
export const ppiForPiece = (m: DepthMap | null | undefined, x: number, y: number, cals: Calibration[]) =>
  m ? depthPpi(x, y, labeled(cals), m) ?? undefined : undefined;
