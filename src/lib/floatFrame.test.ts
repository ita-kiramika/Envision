import { describe, expect, it } from 'vitest';
import { canFloat, knownFloat, frameGrain, framePrice, frameOutlines, frameTier, frameWords, framedSize, placedFramePrice } from './floatFrame';
import type { Product } from './types';

const canvas = (h: number, w: number, extra: Partial<Product> = {}): Product => ({
  id: 'c', name: 'C', artist: 'A', heightIn: h, widthIn: w, cutout: '', url: '', kind: 'wall', floatFrame: true, aspect: w / h, ...extra,
});

describe('floating frames', () => {
  it('offers 1/8 and 2 inch floats, and moves 3 and 3/8 inch saves to the nearest', () => {
    expect(knownFloat(2)).toBe(2);
    expect(knownFloat(0.375)).toBe(0.125);
    expect(knownFloat(0.125)).toBe(0.125);
    expect(knownFloat(3)).toBe(2);
    expect(knownFloat(undefined)).toBeUndefined();
  });

  it('prices a piece at the smallest size that holds it either way up', () => {
    expect(frameTier(16, 20)?.w).toBe(20);
    expect(framePrice(16, 20, 'pine')).toBe(178);
    expect(framePrice(8, 10, 'walnut')).toBe(262);
    expect(framePrice(16, 14, 'cherry')).toBe(174);
    expect(framePrice(21, 12, 'maple')).toBe(287);
    expect(framePrice(24, 24, 'walnut')).toBe(499);
    expect(frameTier(30, 20)).toBeNull();
  });

  it('adds the reveal and frame face to each side', () => {
    expect(framedSize(16, 20)).toEqual({ w: 17, h: 21 });
    expect(frameWords(canvas(20, 16, { aspect: 0.7 }))).toBe('Adds 1" each way: 20 x 16" becomes 21 x 17"');
    expect(frameWords(canvas(20, 16, { aspect: 0.7 }), undefined, 2)).toBe('Adds 4 3/4" each way: 20 x 16" becomes 24 3/4 x 20 3/4"');
  });

  it('only offers frames on flagged wall pieces that fit', () => {
    expect(canFloat(canvas(20, 16))).toBe(true);
    expect(canFloat(canvas(20, 16, { floatFrame: false }))).toBe(false);
    expect(canFloat(canvas(20, 16, { kind: 'object' }))).toBe(false);
    expect(canFloat(canvas(36, 24))).toBe(false);
  });

  it('reports the frame price on a placed piece', () => {
    const p = canvas(20, 16);
    expect(placedFramePrice({ uid: 'u', productId: 'c', x: 0, y: 0, nudge: 0, frame: 'walnut' }, p)).toBe(460);
    expect(placedFramePrice({ uid: 'u', productId: 'c', x: 0, y: 0, nudge: 0 }, p)).toBeNull();
  });

  it('draws the frame outside the canvas, straight on and turned', () => {
    const view = { width: 1000, height: 800 };
    const f = frameOutlines(view, 500, 400, 160, 200, 10);
    expect(f.outer[0]).toEqual([500 - 80 - 5, 400 - 100 - 5]);
    expect(f.gap[2]).toEqual([500 + 80 + 1.25, 400 + 100 + 1.25]);
    const wide = frameOutlines(view, 500, 400, 160, 200, 10, 0, 2);
    expect(wide.gap[2]).toEqual([500 + 80 + 20, 400 + 100 + 20]);
    const t = frameOutlines(view, 500, 400, 160, 200, 10, 30);
    expect(t.outer.length).toBe(18);
    expect(Math.min(...t.outer.map((q) => q[0]))).toBeLessThan(Math.min(...t.gap.map((q) => q[0])));
  });
});

import { cleanInset, innerAspect } from './api';
describe('cutout margin', () => {
  it('trims the shape and ignores bad values', () => {
    expect(cleanInset([0.1, 0.1, 0.1, 0.1])).toEqual([0.1, 0.1, 0.1, 0.1]);
    expect(cleanInset([0, 0, 0, 0])).toBeUndefined();
    expect(cleanInset([0.5, 0, 0, 0])).toBeUndefined();
    expect(cleanInset(null)).toBeUndefined();
    expect(innerAspect(0.775833, [0.0957, 0.1008, 0.0937, 0.1175])).toBeCloseTo(0.8045, 3);
    expect(innerAspect(0.8, undefined)).toBe(0.8);
  });

  it('draws a steady wood grain inside the frame face', () => {
    const o = frameOutlines({ width: 1000, height: 800 } as never, 500, 400, 160, 200, 10);
    const a = frameGrain(o.outer, o.gap, 10, 'x-walnut');
    const b = frameGrain(o.outer, o.gap, 10, 'x-walnut');
    expect(a).toEqual(b);
    expect(a.sides).toHaveLength(4);
    expect(a.lines.length).toBeGreaterThanOrEqual(28);
    const [x0, y0] = o.outer[0];
    const [x1, y1] = o.outer[2];
    for (const l of a.lines) for (const [x, y] of l.pts) {
      expect(x).toBeGreaterThanOrEqual(x0 - 0.01);
      expect(x).toBeLessThanOrEqual(x1 + 0.01);
      expect(y).toBeGreaterThanOrEqual(y0 - 0.01);
      expect(y).toBeLessThanOrEqual(y1 + 0.01);
      // never inside the gap around the canvas
      const inGap = x > o.gap[0][0] + 0.01 && x < o.gap[2][0] - 0.01 && y > o.gap[0][1] + 0.01 && y < o.gap[2][1] - 0.01;
      expect(inGap).toBe(false);
    }
  });
});
