import { describe, expect, it } from 'vitest';
import { depthAt, depthPpi, unpackDepth, type DepthMap } from './depth';
import type { Calibration } from './types';

/** A floor seen from a level camera: true disparity grows linearly below the horizon. */
function floorMap(w = 40, h = 30, photoW = 800, photoH = 600): DepthMap {
  const d = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d[j * w + i] = Math.max(0.05, (j + 0.5) / h - 0.4);
  let lo = Infinity;
  let hi = -Infinity;
  d.forEach((v) => ((lo = Math.min(lo, v)), (hi = Math.max(hi, v))));
  return { w, h, d, lo, hi, photoW, photoH };
}

const cal = (x: number, yTop: number, yBot: number, inches: number): Calibration => ({ x1: x, y1: yTop, x2: x, y2: yBot, inches });

describe('depth map', () => {
  it('unpacks the photo tool format', () => {
    const buf = new ArrayBuffer(16 + 4 * 2);
    const v = new DataView(buf);
    v.setUint32(0, 2, true);
    v.setUint32(4, 2, true);
    v.setFloat32(8, 1, true);
    v.setFloat32(12, 3, true);
    [0, 65535, 32768, 0].forEach((q, i) => v.setUint16(16 + i * 2, q, true));
    const m = unpackDepth(buf, 100, 100);
    expect(m.w).toBe(2);
    expect(m.d[0]).toBeCloseTo(1);
    expect(m.d[1]).toBeCloseTo(3);
    expect(m.d[2]).toBeCloseTo(2, 2);
  });

  it('reads a point as the median of its patch', () => {
    const m = floorMap();
    m.d[15 * m.w + 20] = 99; // one stray value
    expect(depthAt(m, 410, 310)).toBeLessThan(1);
  });
});

describe('sizes from depth', () => {
  it('keeps the measured size where the measurement is, and shrinks pieces farther back', () => {
    const m = floorMap();
    const c = cal(400, 400, 500, 30); // a 30" table near the bottom
    const here = depthPpi(400, 450, [c], m)!;
    expect(here).toBeCloseTo(100 / 30, 3);
    const far = depthPpi(400, 330, [c], m)!;
    const near = depthPpi(400, 590, [c], m)!;
    expect(far).toBeLessThan(here);
    expect(near).toBeGreaterThan(here);
  });

  it('with two measurements, fits both exactly', () => {
    const m = floorMap();
    const a = cal(200, 300, 360, 20); // farther: 3 px/in
    const b = cal(600, 420, 580, 32); // nearer: 5 px/in
    expect(depthPpi(200, 330, [a, b], m)).toBeCloseTo(3, 1);
    expect(depthPpi(600, 500, [a, b], m)).toBeCloseTo(5, 1);
  });

  it('never goes wild', () => {
    const m = floorMap();
    const c = cal(400, 400, 500, 30);
    const p = 100 / 30;
    for (let y = 0; y <= 600; y += 50) {
      const v = depthPpi(400, y, [c], m)!;
      expect(v).toBeGreaterThanOrEqual(p * 0.4 - 1e-9);
      expect(v).toBeLessThanOrEqual(p * 2.5 + 1e-9);
    }
  });

  it('gives nothing without a measurement', () => {
    expect(depthPpi(1, 1, [], floorMap())).toBeNull();
  });
});
