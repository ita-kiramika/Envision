import type { RoomPhoto } from './types';

/**
 * "Brighten and clean up", done in the customer's browser (no upload, no server):
 * white balance from bright neutral surfaces (walls, ceilings), shadow lift,
 * a touch of contrast and colour, and gentle sharpening. Adapts to dark photos.
 */
export async function enhanceInBrowser(room: RoomPhoto): Promise<RoomPhoto> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = room.src;
  });
  const { width: w, height: h } = room;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const id = ctx.getImageData(0, 0, w, h);
  const out = await enhanceOffThread(id.data, w, h);
  id.data.set(out);
  ctx.putImageData(id, 0, 0);
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('enhance failed'))), 'image/jpeg', 0.92));
  return { src: URL.createObjectURL(blob), width: w, height: h };
}

/** Runs enhancePixels in a worker when the browser allows it, otherwise right here. */
async function enhanceOffThread(data: Uint8ClampedArray, w: number, h: number): Promise<Uint8ClampedArray> {
  if (typeof Worker === 'undefined') return enhancePixels(data, w, h);
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./enhance.worker.ts', import.meta.url), { type: 'module' });
    const copy = new Uint8ClampedArray(data);
    return await new Promise<Uint8ClampedArray>((res, rej) => {
      worker!.onmessage = (e: MessageEvent<Uint8ClampedArray>) => res(e.data);
      worker!.onerror = (e) => rej(e);
      worker!.postMessage({ data: copy, w, h }, [copy.buffer]);
    });
  } catch {
    return enhancePixels(data, w, h);
  } finally {
    worker?.terminate();
  }
}

/** Pure function over RGBA bytes so it can be unit-tested. */
export function enhancePixels(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const n = w * h;
  // 1. stats: mean luminance, and the colour of bright low-saturation pixels
  let lumSum = 0;
  const lums = new Float32Array(n);
  for (let i = 0, p = 0; p < n; p++, i += 4) {
    const l = (0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]) / 255;
    lums[p] = l;
    lumSum += l;
  }
  const mean = lumSum / n;
  const dark = mean < 0.42;
  const sorted = Float32Array.from(lums).sort();
  const brightCut = sorted[Math.floor(n * 0.7)];
  let rs = 0, gs = 0, bs = 0, cnt = 0;
  for (let i = 0, p = 0; p < n; p++, i += 4) {
    if (lums[p] < brightCut) continue;
    const r = src[i], g = src[i + 1], b = src[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx === 0 || (mx - mn) / mx > 0.24) continue;
    rs += r; gs += g; bs += b; cnt++;
  }
  let gr = 1, gg = 1, gb = 1;
  if (cnt > 500) {
    const m = (rs + gs + bs) / 3;
    const k = dark ? 0.8 : 0.5;
    const clamp = (v: number) => Math.min(1.25, Math.max(0.8, v));
    gr = 1 + (clamp(m / rs) - 1) * k;
    gg = 1 + (clamp(m / gs) - 1) * k;
    gb = 1 + (clamp(m / bs) - 1) * k;
  }
  const expo = dark ? 1.08 : 1;
  const lift = dark ? 0.2 : 0.09;
  const sat = 1.06;
  const contrast = dark ? 1.02 : 1.05;

  // 2. tone + colour
  const tone = new Float32Array(n * 3);
  for (let i = 0, p = 0; p < n; p++, i += 4) {
    let r = (src[i] / 255) * gr * expo, g = (src[i + 1] / 255) * gg * expo, b = (src[i + 2] / 255) * gb * expo;
    const l = (r + g + b) / 3;
    const add = lift * (1 - l) * (1 - l) * l * 2.2;
    r += add; g += add; b += add;
    const l2 = 0.299 * r + 0.587 * g + 0.114 * b;
    r = l2 + (r - l2) * sat; g = l2 + (g - l2) * sat; b = l2 + (b - l2) * sat;
    r = 0.5 + (r - 0.5) * contrast; g = 0.5 + (g - 0.5) * contrast; b = 0.5 + (b - 0.5) * contrast;
    tone[p * 3] = r; tone[p * 3 + 1] = g; tone[p * 3 + 2] = b;
  }

  // 3. gentle unsharp mask (3x3 box blur)
  const amt = dark ? 0.12 : 0.25;
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      for (let ch = 0; ch < 3; ch++) {
        let s = 0, k = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            s += tone[(yy * w + xx) * 3 + ch];
            k++;
          }
        }
        const v = tone[p * 3 + ch];
        out[p * 4 + ch] = Math.round(Math.min(1, Math.max(0, v + (v - s / k) * amt)) * 255);
      }
      out[p * 4 + 3] = 255;
    }
  }
  return out;
}
