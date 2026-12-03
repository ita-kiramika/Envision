import { describe, expect, it } from 'vitest';
import { estimateWallAngle, wallColumns, focal } from './perspective';

/** Draw wall lines (heights relative to the horizon) for a wall turned `deg`, as the model sees them. */
function wallPhoto(deg: number, W = 480, H = 360) {
  const g = new Uint8ClampedArray(W * H).fill(200);
  const v = { width: W, height: H };
  const f = focal(v);
  const t = (deg * Math.PI) / 180;
  for (const Y of [-150, -90, 60, 140]) {
    for (let s = -400; s <= 400; s += 0.5) {
      const k = f / (f + s * Math.sin(t));
      if (k <= 0) continue;
      const x = Math.round(W / 2 + s * Math.cos(t) * k);
      const y = Math.round(H / 2 + Y * k);
      for (const dy of [0, 1]) if (x >= 0 && x < W && y + dy >= 0 && y + dy < H) g[(y + dy) * W + x] = 40;
    }
  }
  return { g, v };
}

describe('wall angle', () => {
  it.each([25, -30, 40])('finds a wall turned %i degrees', (deg) => {
    const { g, v } = wallPhoto(deg);
    const est = estimateWallAngle(g, v.width, v.height, v, v.width / 2, v.height / 2, 120);
    expect(Math.abs(est - deg)).toBeLessThanOrEqual(4);
  });
  it('says 0 for a wall facing the camera', () => {
    const { g, v } = wallPhoto(0);
    expect(estimateWallAngle(g, v.width, v.height, v, v.width / 2, v.height / 2, 120)).toBe(0);
  });
  it('keeps the piece its listed size at its centre and shrinks the far side', () => {
    const v = { width: 1000, height: 800 };
    const cols = wallColumns(v, 500, 400, 200, 100, 30, 4);
    const mid = cols[2];
    expect(mid.bottom - mid.top).toBeCloseTo(100);
    expect(cols[4].bottom - cols[4].top).toBeLessThan(cols[0].bottom - cols[0].top);
  });
});
