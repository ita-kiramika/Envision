import { describe, expect, it } from 'vitest';
import { calibrationPpi, ppiAt, pieceHeightPx } from './scale';

const switchPlate = { x1: 100, y1: 300, x2: 100, y2: 390, inches: 4.5 }; // 20 px/in at y=390
const counter = { x1: 400, y1: 700, x2: 400, y2: 1060, inches: 12 }; // 30 px/in at y=1060

describe('scale', () => {
  it('computes px per inch from a line', () => {
    expect(calibrationPpi(switchPlate)).toBeCloseTo(20);
  });
  it('returns null with no calibration', () => {
    expect(ppiAt(500, [])).toBeNull();
  });
  it('is constant with one calibration', () => {
    expect(ppiAt(10, [switchPlate])).toBeCloseTo(20);
    expect(ppiAt(2000, [switchPlate])).toBeCloseTo(20);
  });
  it('interpolates between two depths', () => {
    const mid = (390 + 1060) / 2;
    expect(ppiAt(mid, [switchPlate, counter])).toBeCloseTo(25);
  });
  it('clamps outside the measured range', () => {
    expect(ppiAt(5000, [switchPlate, counter])).toBeCloseTo(36); // 30 * 1.2
    expect(ppiAt(-5000, [switchPlate, counter])).toBeCloseTo(16); // 20 * 0.8
  });
  it('sizes a piece and applies fine-tune', () => {
    expect(pieceHeightPx(11, 390, [switchPlate])).toBeCloseTo(220);
    expect(pieceHeightPx(11, 390, [switchPlate], 10)).toBeCloseTo(242);
  });
});

import { pieceSizePx } from './scale';
describe('pieceSizePx', () => {
  const cal = [{ x1: 0, y1: 0, x2: 0, y2: 100, inches: 10 }]; // 10 px per inch
  it('sizes upright pieces by height', () => {
    expect(pieceSizePx({ heightIn: 11, widthIn: 7 }, 0.5, 100, cal)).toEqual({ h: 110, w: 55 });
  });
  it('sizes a flat platter by its longest side', () => {
    const s = pieceSizePx({ kind: 'object', heightIn: 0.5, widthIn: 5.5, depthIn: 13.5 }, 2.5, 100, cal)!;
    expect(s.w).toBeCloseTo(135);
    expect(s.h).toBeCloseTo(54);
  });
});

import { realSize } from './scale';
describe('realSize', () => {
  it('keeps the listed height when the cutout fits it', () => {
    const r = realSize({ kind: 'object', heightIn: 9.5, widthIn: 3.5 }, 0.4);
    expect(r.rule).toBe('height');
    expect(r.h).toBeCloseTo(9.5);
  });
  it('turns a long wall piece listed height-first (fish, 11 x 2, wide cutout)', () => {
    const r = realSize({ kind: 'wall', heightIn: 11, widthIn: 2 }, 4184 / 1200);
    expect(r.rule).toBe('turned');
    expect(r.w).toBeCloseTo(11);
    expect(r.h).toBeLessThan(4);
  });
  it('turns a menorah listed 11.5 x 1 x 5 with a wide cutout', () => {
    const r = realSize({ kind: 'object', heightIn: 11.5, widthIn: 1, depthIn: 5 }, 1474 / 900);
    expect(r.w).toBeCloseTo(11.5);
    expect(r.h).toBeLessThan(8);
  });
  it('never shows a piece bigger than its largest number (round bowl, oval cutout)', () => {
    const r = realSize({ kind: 'object', heightIn: 12, widthIn: 12 }, 1434 / 900);
    expect(Math.max(r.w, r.h)).toBeLessThanOrEqual(12 * 1.05 + 1e-9);
    expect(r.rule).toBe('capped');
  });
  it('turns a landscape print listed as 12 x 17 only when the cutout is landscape', () => {
    expect(realSize({ kind: 'wall', heightIn: 12, widthIn: 17 }, 17 / 12).rule).toBe('height');
    const tall = realSize({ kind: 'wall', heightIn: 12, widthIn: 17 }, 12 / 17);
    expect(tall.h).toBeCloseTo(17);
  });
  it('ignores a wall piece thickness when matching', () => {
    const r = realSize({ kind: 'wall', heightIn: 15, widthIn: 15, depthIn: 2.25 }, 1);
    expect(r.h).toBeCloseTo(15);
  });
});

describe('realSize safety', () => {
  it('trusts a labeled height even when the cutout is odd (Geo with branches)', () => {
    const r = realSize({ kind: 'object', heightIn: 9.75, widthIn: 5.5, depthIn: 5, sizeSure: true }, 1.1);
    expect(r.rule).toBe('height');
    expect(r.h).toBeCloseTo(9.75);
  });
  it('does not turn an object for a small mismatch (Folded Vases with props)', () => {
    expect(realSize({ kind: 'object', heightIn: 5.25, widthIn: 3, depthIn: 3 }, 992 / 900).h).toBeGreaterThan(4);
  });
  it('does not cap a piece when only its height is known (set of jars)', () => {
    const r = realSize({ kind: 'object', heightIn: 8.5 }, 2);
    expect(r.w).toBeCloseTo(17);
  });
  it('still turns a peapod listed 14 x 5 x 1 lying on its side', () => {
    expect(realSize({ kind: 'object', heightIn: 14, widthIn: 5, depthIn: 1 }, 2.6).w).toBeCloseTo(14);
  });
});

import { REFERENCE_OBJECTS, scaleWarnings } from './scale';
describe('scaleWarnings', () => {
  const room = { width: 1200, height: 1600 };
  const door = (y1: number, y2: number, x2 = 500) => ({ x1: 500, y1, x2, y2, inches: 80, label: 'Door (floor to top)' });
  it('lists big references first', () => {
    expect(REFERENCE_OBJECTS[0].label).toMatch(/door/i);
  });
  it('is quiet for a good door line', () => {
    expect(scaleWarnings([door(300, 1300)], room)).toEqual([]); // 12.5 px/in, photo 128" tall
  });
  it('warns when a height runs sideways', () => {
    expect(scaleWarnings([door(600, 640, 1300)], room)[0]).toMatch(/Line 1 runs sideways/);
  });
  it('warns when the photo would be tiny', () => {
    // A door drawn over 1500 px of a 1600 px photo: the photo is about 85" tall, fine.
    expect(scaleWarnings([door(50, 1550)], room)).toEqual([]);
    // A switch drawn over most of the photo: about 5 inches tall.
    const sw = { x1: 500, y1: 100, x2: 500, y2: 1500, inches: 4.5, label: 'Light switch cover' };
    expect(scaleWarnings([sw], room)[0]).toMatch(/only about 5 inches/);
  });
  it('warns when the photo would be huge', () => {
    expect(scaleWarnings([door(1000, 1100)], room)[0]).toMatch(/about 107 feet/);
  });
  it('warns when a line is short', () => {
    const sw = { x1: 500, y1: 500, x2: 500, y2: 560, inches: 4.5, label: 'Light switch cover' }; // 60 px of 1600
    expect(scaleWarnings([sw], room)[0]).toMatch(/Line 1 is short/);
  });
  it('skips lines with no height yet', () => {
    expect(scaleWarnings([{ x1: 0, y1: 0, x2: 0, y2: 10, inches: 0 }], room)).toEqual([]);
  });
});
