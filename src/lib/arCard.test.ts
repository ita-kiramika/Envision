import { describe, expect, it } from 'vitest';
import type { Product } from './types';
import { framedInches, hasFrame } from './arCard';

const canvas: Product = {
  id: 'c1', name: 'Canvas', artist: 'A', kind: 'wall', heightIn: 20, widthIn: 16, sizeSure: true,
  cutout: 'products/c.webp', url: 'https://example.com/c', floatFrame: true, frameKind: 'float',
};
const print: Product = { ...canvas, id: 'p1', floatFrame: false, frameKind: 'frame' };

describe('AR card frames', () => {
  it('adds a Thames float: 1/8" float plus the 3/8" face on each side', () => {
    expect(hasFrame(canvas, { frame: 'maple', float: 0.125 }, 0.8)).toBe(true);
    expect(framedInches(canvas, { frame: 'maple', float: 0.125 }, 0.8)).toEqual({ w: 17, h: 21 });
  });
  it('adds a mat and frame to a print', () => {
    expect(framedInches(print, { framing: { finish: 'black', mat: 'soft', matIn: 2 } }, 0.8)).toEqual({ w: 21.75, h: 25.75 });
  });
  it('ignores a frame the piece does not offer', () => {
    expect(hasFrame(print, { frame: 'maple' }, 0.8)).toBe(false);
    expect(framedInches(print, { frame: 'maple' }, 0.8)).toEqual({ w: 16, h: 20 });
  });
});
