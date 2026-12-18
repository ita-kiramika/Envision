import { describe, expect, it } from 'vitest';
import { barPlace, dragAngle, nudgeWords, resizeNudge } from './handles';

describe('resizeNudge', () => {
  const anchor = { x: 100, y: 200 };
  it('grows when the handle moves away from the anchor', () => {
    expect(resizeNudge(anchor, { x: 150, y: 200 }, { x: 160, y: 200 }, 0)).toBe(20);
  });
  it('shrinks when it moves in, starting from an existing tune', () => {
    expect(resizeNudge(anchor, { x: 150, y: 200 }, { x: 140, y: 200 }, 10)).toBe(-12);
  });
  it('stays within the allowed range', () => {
    expect(resizeNudge(anchor, { x: 150, y: 200 }, { x: 400, y: 200 }, 0)).toBe(30);
    expect(resizeNudge(anchor, { x: 150, y: 200 }, { x: 101, y: 200 }, 0)).toBe(-30);
  });
  it('ignores a drag that starts on the anchor', () => {
    expect(resizeNudge(anchor, anchor, { x: 300, y: 300 }, 5)).toBe(5);
  });
});

describe('dragAngle', () => {
  it('turns with a sideways drag and stops at 60', () => {
    expect(dragAngle(0, 40)).toBe(14);
    expect(dragAngle(50, 100)).toBe(60);
    expect(dragAngle(0, -400)).toBe(-60);
  });
});

describe('barPlace', () => {
  const area = { w: 400, h: 300 };
  const bar = { w: 200, h: 60 };
  it('sits above the piece when there is room', () => {
    expect(barPlace({ left: 150, top: 120, right: 250, bottom: 200 }, area, bar)).toEqual({ left: 100, top: 50, side: 'above' });
  });
  it('goes below when the piece is near the top', () => {
    expect(barPlace({ left: 150, top: 20, right: 250, bottom: 100 }, area, bar).side).toBe('below');
  });
  it('stays inside the photo sideways', () => {
    expect(barPlace({ left: 0, top: 120, right: 40, bottom: 200 }, area, bar).left).toBe(4);
    expect(barPlace({ left: 380, top: 120, right: 400, bottom: 200 }, area, bar).left).toBe(196);
  });
  it('falls back to the top edge for a piece that fills the photo', () => {
    expect(barPlace({ left: 0, top: 0, right: 400, bottom: 300 }, area, bar).side).toBe('inside');
  });
});

describe('nudgeWords', () => {
  it('reads plainly', () => {
    expect(nudgeWords(0)).toBe('Listed size');
    expect(nudgeWords(6)).toBe('+6%');
    expect(nudgeWords(-3)).toBe('-3%');
  });
});

describe('resizeNudge on a small piece', () => {
  it('needs a longer drag when a minimum distance is set', () => {
    const a = { x: 0, y: 0 }, s = { x: 20, y: 0 }, n = { x: 32, y: 0 };
    expect(resizeNudge(a, s, n, 0)).toBe(30);
    expect(resizeNudge(a, s, n, 0, 140)).toBe(9);
  });
  it('still shrinks without going below the limit', () => {
    expect(resizeNudge({ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 0 }, 0, 140)).toBe(-14);
  });
});

import { loupeBox } from './handles';
describe('loupeBox', () => {
  const view = { ox: 10, oy: 10, w: 450, h: 300 };
  const overlaps = (b: { left: number; top: number }, at: { x: number; y: number }) =>
    at.x > b.left && at.x < b.left + 128 && at.y > b.top && at.y < b.top + 128;
  it('sits above the finger when there is room', () => {
    const at = { x: 200, y: 250 };
    const b = loupeBox(at, view, 64, 36);
    expect(b).toEqual({ left: 136, top: 86 });
    expect(overlaps(b, at)).toBe(false);
  });
  it('moves beside the finger near the top, away from the edge', () => {
    const left = loupeBox({ x: 60, y: 40 }, view, 64, 36);
    expect(left.left).toBe(96); // to the right
    const right = loupeBox({ x: 420, y: 40 }, view, 64, 36);
    expect(right.left).toBe(256); // to the left
    expect(overlaps(left, { x: 60, y: 40 })).toBe(false);
    expect(overlaps(right, { x: 420, y: 40 })).toBe(false);
  });
  it('stays on the photo', () => {
    const b = loupeBox({ x: 15, y: 305 }, view, 64, 36);
    expect(b.left).toBeGreaterThanOrEqual(10);
    expect(b.top + 128).toBeLessThanOrEqual(310);
  });
});

import { cornerHandle } from './handles';
describe('cornerHandle', () => {
  it('uses the corner for a normal-sized piece', () => {
    expect(cornerHandle({ x: 0, y: 0, w: 200, h: 100 }, 1)).toEqual({ x: 200, y: 100 });
  });
  it('pushes the handle out for a tiny piece, along the diagonal', () => {
    const c = cornerHandle({ x: 100, y: 100, w: 10, h: 10 }, 1, 28);
    expect(Math.hypot(c.x - 105, c.y - 105)).toBeCloseTo(28);
    expect(c.x).toBeCloseTo(c.y);
  });
  it('scales with the zoom', () => {
    const c = cornerHandle({ x: 0, y: 0, w: 10, h: 10 }, 2, 28);
    expect(Math.hypot(c.x - 5, c.y - 5)).toBeCloseTo(56);
  });
});
