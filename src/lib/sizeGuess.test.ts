import { describe, expect, it } from 'vitest';
import { guessedInches, guessedPpi, ppiForPieceOrGuess, readSizeGuess } from './depth';

// A 4 x 2 grid for a 1000 x 500 photo: top row 0.01 (10 px/in), bottom row 0.02 (20 px/in).
const g = readSizeGuess({ w: 4, h: 2, ppi: [0.01, 0.01, 0.01, 0.01, 0.02, 0.02, 0.02, 0.02] }, 1000, 500);

describe('size guessed from the photo', () => {
  it('gives pixels per inch at a point', () => {
    expect(guessedPpi(g, 500, 100)).toBeCloseTo(10);
    expect(guessedPpi(g, 500, 400)).toBeCloseTo(20);
  });
  it('turns a line into inches', () => {
    expect(guessedInches(g, { x1: 100, y1: 10, x2: 100, y2: 210, inches: 0 })).toBeCloseTo(20);
  });
  it('is only used when nothing is measured', () => {
    expect(ppiForPieceOrGuess(null, 500, 100, [], g)).toBeCloseTo(10);
    expect(ppiForPieceOrGuess(null, 500, 100, [{ x1: 0, y1: 0, x2: 0, y2: 100, inches: 5 }], g)).toBeUndefined();
    expect(ppiForPieceOrGuess(null, 500, 100, [], null)).toBeUndefined();
  });
  it('rejects a broken reply', () => {
    expect(() => readSizeGuess({ w: 4, h: 2, ppi: [1] }, 10, 10)).toThrow();
  });
});
