import { describe, expect, it } from 'vitest';
import { drawingPixels } from './drawing';

function scene(w: number, h: number) {
  // a light wall over a dark floor, with a mid-tone table, plus noise like a real photo
  const d = new Uint8ClampedArray(w * h * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 30;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const base = y > h * 0.7 ? [90, 60, 40] : x > w * 0.3 && x < w * 0.6 && y > h * 0.45 ? [150, 110, 80] : [225, 220, 210];
      const i = (y * w + x) * 4;
      d[i] = base[0] + rnd(); d[i + 1] = base[1] + rnd(); d[i + 2] = base[2] + rnd(); d[i + 3] = 255;
    }
  return d;
}

describe('drawingPixels', () => {
  const w = 120, h = 80;
  const out = drawingPixels(scene(w, h), w, h);
  const px = (x: number, y: number) => Array.from(out.slice((y * w + x) * 4, (y * w + x) * 4 + 3));

  it('keeps the size and is opaque', () => {
    expect(out.length).toBe(w * h * 4);
    for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(255);
  });

  it('flattens noise into a few colours', () => {
    const set = new Set<string>();
    for (let i = 0; i < out.length; i += 4) set.add(`${out[i]},${out[i + 1]},${out[i + 2]}`);
    expect(set.size).toBeLessThanOrEqual(25); // 10 fills plus their inked versions
    // inside one area the colour is flat
    expect(px(10, 10)).toEqual(px(20, 20));
    expect(px(100, 75)).toEqual(px(110, 72));
  });

  it('draws an ink line where the wall meets the floor', () => {
    const y = Math.round(h * 0.7);
    const rows = [y - 2, y - 1, y, y + 1].map((yy) => px(10, yy));
    const ink = [74, 63, 53];
    const near = rows.some((c) => c.every((v, i) => Math.abs(v - ink[i]) < 40));
    expect(near).toBe(true);
    expect(px(10, 10)).not.toEqual(px(10, 78));
  });

  it('gives the same drawing every time', () => {
    expect(drawingPixels(scene(w, h), w, h)).toEqual(out);
  });
});
