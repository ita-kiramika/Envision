import { describe, expect, it } from 'vitest';
import { canFrame, framingAdd, framingAddWH, framingLabel, framingWords, placedFraming, DEFAULT_FRAMING } from './pictureFrame';
import { frameDrawing, outlineBox } from './frameDraw';
import type { Placed, Product } from './types';

const print = (h: number, w: number, extra: Partial<Product> = {}): Product => ({
  id: 'p', name: 'P', artist: 'A', heightIn: h, widthIn: w, cutout: '', url: '', kind: 'wall', frameKind: 'frame', aspect: w / h, ...extra,
});
const placed = (extra: Partial<Placed> = {}): Placed => ({ uid: 'u', productId: 'p', x: 500, y: 400, nudge: 0, ...extra });

describe('picture frames and mats', () => {
  it('is offered only on wall pieces set to frame in admin', () => {
    expect(canFrame(print(16, 12))).toBe(true);
    expect(canFrame(print(16, 12, { frameKind: 'float' }))).toBe(false);
    expect(canFrame(print(16, 12, { frameKind: undefined }))).toBe(false);
    expect(canFrame(print(16, 12, { kind: 'object' }))).toBe(false);
  });

  it('says how the mat and frame change the size', () => {
    expect(framingAdd({ finish: 'black', mat: 'soft', matIn: 2 })).toBe(5.75);
    expect(framingAdd({ finish: 'black', mat: null, matIn: 2 })).toBe(1.75);
    expect(framingAddWH({ finish: 'white', mat: 'bright', matIn: 1.875, matInY: 2.875 })).toEqual({ w: 5.5, h: 7.5 });
    expect(framingWords(print(16, 12), undefined, DEFAULT_FRAMING)).toBe('Adds about 5 3/4" each way: 16 x 12" becomes about 21 3/4 x 17 3/4"');
  });

  it('names the look in plain words', () => {
    expect(framingLabel({ finish: 'gold', mat: 'ivory', matIn: 2.5 })).toBe('Gold frame with a 2 1/2" ivory mat');
    expect(framingLabel({ finish: 'natural', mat: null, matIn: 2 })).toBe('Natural wood frame, no mat');
  });

  it('ignores framing on a piece that no longer offers it', () => {
    expect(placedFraming(placed({ framing: DEFAULT_FRAMING }), print(16, 12))).toEqual(DEFAULT_FRAMING);
    expect(placedFraming(placed({ framing: DEFAULT_FRAMING }), print(16, 12, { frameKind: undefined }))).toBeNull();
  });

  it('draws the frame outside the mat, scaled to the piece', () => {
    const view = { width: 1000, height: 800 };
    // 12" wide drawn 240px wide: 20px per inch. A 2" mat and 7/8" frame reach 57.5px out.
    const d = frameDrawing(view, placed({ framing: DEFAULT_FRAMING }), print(16, 12), 0.75, 240, 320)!;
    const b = outlineBox(d.outer);
    expect(b.w).toBeCloseTo(240 + 2 * 57.5, 5);
    expect(b.h).toBeCloseTo(320 + 2 * 57.5, 5);
    expect(d.shapes.length).toBeGreaterThan(10);
    expect(frameDrawing(view, placed(), print(16, 12), 0.75, 240, 320)).toBeNull();
  });
});
