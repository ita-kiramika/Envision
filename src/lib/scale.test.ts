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
