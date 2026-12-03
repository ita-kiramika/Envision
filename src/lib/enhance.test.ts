import { describe, expect, it } from 'vitest';
import { enhancePixels } from './enhance';

function image(w: number, h: number, rgb: [number, number, number]) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) a.set([...rgb, 255], i * 4);
  return a;
}
const avg = (a: Uint8ClampedArray, ch: number) => {
  let s = 0;
  for (let i = ch; i < a.length; i += 4) s += a[i];
  return s / (a.length / 4);
};

describe('enhancePixels', () => {
  it('pulls a blue-tinted white wall toward neutral', () => {
    const src = image(40, 40, [200, 210, 235]);
    const out = enhancePixels(src, 40, 40);
    const before = 235 - 200;
    const after = avg(out, 2) - avg(out, 0);
    expect(after).toBeLessThan(before);
  });
  it('brightens a dark photo', () => {
    const src = image(40, 40, [60, 55, 50]);
    const out = enhancePixels(src, 40, 40);
    expect(avg(out, 1)).toBeGreaterThan(55);
  });
  it('keeps the image size and alpha', () => {
    const out = enhancePixels(image(7, 5, [120, 120, 120]), 7, 5);
    expect(out.length).toBe(7 * 5 * 4);
    expect(out[3]).toBe(255);
  });
});
