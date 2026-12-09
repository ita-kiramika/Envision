import type { RoomPhoto } from './types';

/**
 * "Drawing view": turns the customer's room photo into a flat, simple drawing, in their browser
 * (no upload, nothing paid). The drawing keeps the photo's exact size, so measurements and
 * placed pieces line up the same in both views.
 */
export async function drawingInBrowser(room: RoomPhoto, maxSide = 900): Promise<RoomPhoto> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = room.src;
  });
  const { width: w, height: h } = room;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const sw = Math.max(1, Math.round(w * k));
  const sh = Math.max(1, Math.round(h * k));
  const small = document.createElement('canvas');
  small.width = sw;
  small.height = sh;
  const sctx = small.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(img, 0, 0, sw, sh);
  const id = sctx.getImageData(0, 0, sw, sh);
  id.data.set(await drawOffThread(id.data, sw, sh));
  sctx.putImageData(id, 0, 0);

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, w, h);
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('drawing failed'))), 'image/jpeg', 0.9));
  return { src: URL.createObjectURL(blob), width: w, height: h };
}

async function drawOffThread(data: Uint8ClampedArray, w: number, h: number): Promise<Uint8ClampedArray> {
  if (typeof Worker === 'undefined') return drawingPixels(data, w, h);
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./drawing.worker.ts', import.meta.url), { type: 'module' });
    const copy = new Uint8ClampedArray(data);
    return await new Promise<Uint8ClampedArray>((res, rej) => {
      worker!.onmessage = (e: MessageEvent<Uint8ClampedArray>) => res(e.data);
      worker!.onerror = (e) => rej(e);
      worker!.postMessage({ data: copy, w, h }, [copy.buffer]);
    });
  } catch {
    return drawingPixels(data, w, h);
  } finally {
    worker?.terminate();
  }
}

const PAPER = [250, 246, 238];
const INK = [74, 63, 53];

/**
 * Pure function over RGBA bytes so it can be unit-tested:
 * smooth the photo while keeping edges (Kuwahara), split it into areas that change only gradually
 * (so a wall lit unevenly stays one area), merge look-alike neighbours, fill each area with one soft
 * colour, and draw a thin ink line where two clearly different areas meet.
 */
export function drawingPixels(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const n = w * h;
  const smooth = kuwahara(src, w, h, Math.max(2, Math.round(Math.max(w, h) / 300)));
  stretch(smooth, n);

  // 1. areas: join neighbours that differ only a little (a gradient never has a big step)
  const parent = new Int32Array(n);
  for (let p = 0; p < n; p++) parent[p] = p;
  const find = (p: number) => {
    while (parent[p] !== p) p = parent[p] = parent[parent[p]];
    return p;
  };
  const union = (a: number, b: number) => {
    a = find(a); b = find(b);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  };
  const step = (a: number, b: number) =>
    Math.max(Math.abs(smooth[a * 3] - smooth[b * 3]), Math.abs(smooth[a * 3 + 1] - smooth[b * 3 + 1]), Math.abs(smooth[a * 3 + 2] - smooth[b * 3 + 2]));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (x + 1 < w && step(p, p + 1) <= 6) union(p, p + 1);
      if (y + 1 < h && step(p, p + w) <= 6) union(p, p + w);
    }

  let seg = relabel(n, find);
  // 2. merge neighbouring areas whose average colours are close (texture, soft shadows)
  for (let round = 0; round < 3; round++) {
    const m = means(seg.id, seg.count, smooth);
    let joined = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        for (const q of [x + 1 < w ? p + 1 : -1, y + 1 < h ? p + w : -1]) {
          if (q < 0) continue;
          const a = seg.id[p], b = seg.id[q];
          if (a === b || find(p) === find(q)) continue;
          if (colourGap(m.rgb, a, b) < 12) { union(p, q); joined++; }
        }
      }
    seg = relabel(n, find);
    if (!joined) break;
  }

  // 3. areas smaller than a coin in the photo join the neighbour they touch most
  const label = absorbSmall(seg.id, seg.count, w, h, Math.max(12, Math.round(n / 3000)));
  const m = means(label, seg.count, smooth);

  // 4. soft fills, a little less saturated and warmed toward paper, so it reads as a drawing
  const pal = new Float32Array(seg.count * 3);
  const bright = new Float32Array(seg.count);
  for (let j = 0; j < seg.count; j++) {
    const r = m.rgb[j * 3], g = m.rgb[j * 3 + 1], b = m.rgb[j * 3 + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    for (let c = 0; c < 3; c++) pal[j * 3 + c] = (l + (m.rgb[j * 3 + c] - l) * 0.8) * 0.82 + PAPER[c] * 0.18;
    bright[j] = 0.299 * pal[j * 3] + 0.587 * pal[j * 3 + 1] + 0.114 * pal[j * 3 + 2];
  }

  // 5. ink where two clearly different areas meet; the line takes a little of the darker side's colour
  const out = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x, j = label[p];
      let other = -1;
      if (x + 1 < w && label[p + 1] !== j && colourGap(m.rgb, j, label[p + 1]) > 30) other = label[p + 1];
      else if (y + 1 < h && label[p + w] !== j && colourGap(m.rgb, j, label[p + w]) > 30) other = label[p + w];
      const tint = other < 0 ? j : bright[other] < bright[j] ? other : j;
      const i = p * 4;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(other < 0 ? pal[j * 3 + c] : pal[tint * 3 + c] * 0.3 + INK[c] * 0.7);
      out[i + 3] = 255;
    }
  return out;
}

function relabel(n: number, find: (p: number) => number) {
  const id = new Int32Array(n);
  const map = new Map<number, number>();
  for (let p = 0; p < n; p++) {
    const r = find(p);
    let v = map.get(r);
    if (v === undefined) map.set(r, (v = map.size));
    id[p] = v;
  }
  return { id, count: map.size };
}

function means(id: Int32Array, count: number, rgb: Float32Array) {
  const sum = new Float64Array(count * 3), area = new Float64Array(count);
  for (let p = 0; p < id.length; p++) {
    const j = id[p];
    area[j]++;
    sum[j * 3] += rgb[p * 3]; sum[j * 3 + 1] += rgb[p * 3 + 1]; sum[j * 3 + 2] += rgb[p * 3 + 2];
  }
  const out = new Float32Array(count * 3);
  for (let j = 0; j < count; j++) if (area[j]) for (let c = 0; c < 3; c++) out[j * 3 + c] = sum[j * 3 + c] / area[j];
  return { rgb: out, area };
}

function colourGap(rgb: Float32Array, a: number, b: number) {
  const dr = rgb[a * 3] - rgb[b * 3], dg = rgb[a * 3 + 1] - rgb[b * 3 + 1], db = rgb[a * 3 + 2] - rgb[b * 3 + 2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/** Spreads the photo's brightness over the full range, so a dark photo still shows its door, window and edges. */
function stretch(rgb: Float32Array, n: number) {
  const hist = new Uint32Array(256);
  for (let p = 0; p < n; p++) hist[Math.min(255, Math.max(0, Math.round(lum(rgb, p))))]++;
  const at = (q: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) if ((acc += hist[v]) >= n * q) return v;
    return 255;
  };
  const lo = at(0.01), hi = at(0.99);
  if (hi - lo < 8) return;
  const a = (240 - 18) / (hi - lo);
  const g = Math.min(3, a); // don't blow up a photo that is nearly one flat colour
  for (let i = 0; i < n * 3; i++) rgb[i] = Math.min(255, Math.max(0, 18 + (rgb[i] - lo) * g));
}

function lum(rgb: Float32Array, p: number) {
  return 0.299 * rgb[p * 3] + 0.587 * rgb[p * 3 + 1] + 0.114 * rgb[p * 3 + 2];
}

/** Edge-keeping smoothing: each pixel takes the mean of whichever of its four corner windows varies least. */
function kuwahara(src: Uint8ClampedArray, w: number, h: number, r: number): Float32Array {
  // summed-area tables of colour and brightness squared make each window O(1)
  const W = w + 1;
  const S = [new Float64Array(W * (h + 1)), new Float64Array(W * (h + 1)), new Float64Array(W * (h + 1))];
  const Q = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let a0 = 0, a1 = 0, a2 = 0, aq = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r0 = src[i], g0 = src[i + 1], b0 = src[i + 2];
      const l = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
      a0 += r0; a1 += g0; a2 += b0; aq += l * l;
      const o = (y + 1) * W + x + 1;
      S[0][o] = S[0][o - W] + a0; S[1][o] = S[1][o - W] + a1; S[2][o] = S[2][o - W] + a2; Q[o] = Q[o - W] + aq;
    }
  }
  const L = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let al = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      al += 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
      const o = (y + 1) * W + x + 1;
      L[o] = L[o - W] + al;
    }
  }
  const box = (t: Float64Array, x0: number, y0: number, x1: number, y1: number) => t[y1 * W + x1] - t[y0 * W + x1] - t[y1 * W + x0] + t[y0 * W + x0];
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let bestV = Infinity, bx0 = 0, by0 = 0, bx1 = 0, by1 = 0;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const x0 = Math.max(0, dx < 0 ? x - r : x), x1 = Math.min(w, (dx < 0 ? x : x + r) + 1);
        const y0 = Math.max(0, dy < 0 ? y - r : y), y1 = Math.min(h, (dy < 0 ? y : y + r) + 1);
        const cnt = (x1 - x0) * (y1 - y0);
        const m = box(L, x0, y0, x1, y1) / cnt;
        const v = box(Q, x0, y0, x1, y1) / cnt - m * m;
        if (v < bestV) { bestV = v; bx0 = x0; by0 = y0; bx1 = x1; by1 = y1; }
      }
      const cnt = (bx1 - bx0) * (by1 - by0);
      const o = (y * w + x) * 3;
      out[o] = box(S[0], bx0, by0, bx1, by1) / cnt;
      out[o + 1] = box(S[1], bx0, by0, bx1, by1) / cnt;
      out[o + 2] = box(S[2], bx0, by0, bx1, by1) / cnt;
    }
  return out;
}

/** Gives each area smaller than minArea the label of the neighbour it borders most; returns new labels. */
function absorbSmall(id: Int32Array, count: number, w: number, h: number, minArea: number): Int32Array {
  const n = w * h;
  const area = new Int32Array(count);
  for (let p = 0; p < n; p++) area[id[p]]++;
  const out = Int32Array.from(id);
  // smallest first, so a speck joins its real surroundings, not another speck
  const order = Array.from({ length: count }, (_, j) => j).filter((j) => area[j] < minArea).sort((a, b) => area[a] - area[b]);
  if (!order.length) return out;
  const pixels = new Map<number, number[]>();
  for (const j of order) pixels.set(j, []);
  for (let p = 0; p < n; p++) pixels.get(id[p])?.push(p);
  const border = new Map<number, number>();
  for (const j of order) {
    border.clear();
    const own = out[pixels.get(j)![0]];
    for (const p of pixels.get(j)!) {
      const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x + 1 < w ? p + 1 : -1, p - w, p + w]) {
        if (q < 0 || q >= n) continue;
        const o = out[q];
        if (o !== own) border.set(o, (border.get(o) ?? 0) + 1);
      }
    }
    let best = -1, bc = 0;
    for (const [o, c] of border) if (c > bc) { best = o; bc = c; }
    if (best >= 0) for (const p of pixels.get(j)!) out[p] = best;
  }
  return out;
}
