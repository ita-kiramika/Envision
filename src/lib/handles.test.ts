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
    expect(nudgeWords(0)).toBe('True size');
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
