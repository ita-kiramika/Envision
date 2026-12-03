/**
 * Wall art on a wall that isn't facing the camera.
 *
 * Model: a level camera (horizon at the photo's middle, focal length about 0.85 x the longer
 * side, which suits phone cameras). The wall is turned `angleDeg` about a vertical axis:
 * positive = its right side goes away from the camera. The piece keeps its listed size at its
 * centre; the far side shrinks and the top and bottom edges slope toward the horizon.
 */
export interface View { width: number; height: number }

export const focal = (v: View) => 0.85 * Math.max(v.width, v.height);

export interface Column { x: number; top: number; bottom: number }

/** Screen columns of a piece w x h (px at its centre) centred at (cx, cy), across `n` strips. */
export function wallColumns(v: View, cx: number, cy: number, w: number, h: number, angleDeg: number, n = 24): Column[] {
  const f = focal(v);
  const px = v.width / 2;
  const yh = v.height / 2;
  const t = (angleDeg * Math.PI) / 180;
  const cols: Column[] = [];
  for (let i = 0; i <= n; i++) {
    const s = -w / 2 + (w * i) / n;
    const k = f / (f + s * Math.sin(t));
    cols.push({
      x: px + (cx - px + s * Math.cos(t)) * k,
      top: yh + (cy - h / 2 - yh) * k,
      bottom: yh + (cy + h / 2 - yh) * k,
    });
  }
  return cols;
}

/**
 * Affine transform for strip i: maps the cutout's own pixels (iw x ih) in that strip onto the
 * screen. Narrow strips make the piecewise-affine result look like a true perspective.
 */
export function stripTransform(cols: Column[], i: number, iw: number, ih: number) {
  const n = cols.length - 1;
  const a = cols[i];
  const b = cols[i + 1];
  const u0 = (iw * i) / n;
  const du = iw / n;
  // source (u, v) -> screen: x = a.x + (u-u0)/du*(b.x-a.x); y = a.top + (u-u0)/du*(b.top-a.top) + v/ih*(a.bottom-a.top)
  const m11 = (b.x - a.x) / du;
  const m12 = (b.top - a.top) / du;
  const m21 = 0;
  const m22 = (a.bottom - a.top) / ih;
  return { a: m11, b: m12, c: m21, d: m22, e: a.x - m11 * u0, f: a.top - m12 * u0, u0, du };
}

/** The quad's bounding box, for shadows, halos and hit areas. */
export function columnsBox(cols: Column[]) {
  const xs = cols.map((c) => c.x);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...cols.map((c) => c.top));
  const y1 = Math.max(...cols.map((c) => c.bottom));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Guess the wall's angle near (cx, cy) from straight, slanted lines in the photo, such as a
 * baseboard, the top of the wall, a shelf or a window edge. Returns degrees, or 0 when the
 * photo gives no clear answer.
 * `gray` is a small grayscale copy of the photo (gw x gh), values 0-255.
 */
export function estimateWallAngle(gray: Uint8ClampedArray | number[], gw: number, gh: number, v: View, cx: number, _cy: number, bandW: number): number {
  const sx = gw / v.width;
  const sy = gh / v.height;
  const x0 = Math.max(1, Math.floor((cx - bandW) * sx));
  const x1 = Math.min(gw - 2, Math.ceil((cx + bandW) * sx));
  if (x1 - x0 < 10) return 0;

  // Edge points whose edge runs within 40 degrees of horizontal.
  const pts: [number, number][] = [];
  const mags: number[] = [];
  for (let y = 1; y < gh - 1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * gw + x;
      const gx = gray[i + 1 - gw] + 2 * gray[i + 1] + gray[i + 1 + gw] - gray[i - 1 - gw] - 2 * gray[i - 1] - gray[i - 1 + gw];
      const gy = gray[i + gw - 1] + 2 * gray[i + gw] + gray[i + gw + 1] - gray[i - gw - 1] - 2 * gray[i - gw] - gray[i - gw + 1];
      const m = Math.abs(gx) + Math.abs(gy);
      if (m > 80 && Math.abs(gy) > Math.abs(gx) * 1.2) {
        pts.push([x, y]);
        mags.push(m);
      }
    }
  }
  if (pts.length < 30) return 0;

  // Hough over slopes: y = x * tan(a) + c.
  const angles: number[] = [];
  for (let a = -40; a <= 40; a += 0.5) angles.push(a);
  const best: { votes: number; slope: number; c: number }[] = [];
  for (const a of angles) {
    const tn = Math.tan((a * Math.PI) / 180);
    const acc = new Map<number, number>();
    for (const [x, y] of pts) {
      const c = Math.round(y - x * tn);
      acc.set(c, (acc.get(c) ?? 0) + 1);
    }
    for (const [c, votes] of acc) {
      const near = (acc.get(c - 1) ?? 0) + (acc.get(c + 1) ?? 0);
      if (votes + near * 0.5 >= 0.45 * (x1 - x0)) best.push({ votes: votes + near * 0.5, slope: tn, c });
    }
  }
  if (!best.length) return 0;
  best.sort((p, q) => q.votes - p.votes);

  const f = focal(v) * sx; // in small-image px
  const pxS = (v.width / 2) * sx;
  const yhS = (v.height / 2) * sy;
  const cxS = cx * sx;
  const ests: number[] = [];
  const used: { slope: number; c: number }[] = [];
  for (const l of best) {
    if (ests.length >= 6) break;
    if (used.some((u) => Math.abs(u.slope - l.slope) < 0.03 && Math.abs(u.c - l.c) < 4)) continue;
    used.push(l);
    const yl = l.c + cxS * l.slope;
    if (Math.abs(yl - yhS) < 0.08 * gh) continue; // too close to the horizon to tell
    // slope = tan(t) * ( (yl-yh) ... ) solved for tan(t); see the model above.
    const tanT = (l.slope * f) / (l.slope * (cxS - pxS) - (yl - yhS));
    if (Math.abs(tanT) < 3) ests.push((Math.atan(tanT) * 180) / Math.PI);
  }
  if (ests.length < 2) return 0;
  ests.sort((p, q) => p - q);
  const med = ests[Math.floor(ests.length / 2)];
  // Lines must broadly agree, or it's guesswork.
  const agree = ests.filter((e) => Math.abs(e - med) < 8).length;
  if (agree < Math.max(2, Math.ceil(ests.length / 2))) return 0;
  const deg = Math.max(-60, Math.min(60, Math.round(med)));
  return Math.abs(deg) < 4 ? 0 : deg;
}

/** A small grayscale copy of the photo for estimateWallAngle (cached per photo). */
const grays = new Map<string, Promise<{ data: Uint8ClampedArray; w: number; h: number }>>();
export function photoGray(src: string, side = 480) {
  let p = grays.get(src);
  if (!p) {
    p = new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const k = side / Math.max(img.naturalWidth, img.naturalHeight);
        const w = Math.round(img.naturalWidth * k);
        const h = Math.round(img.naturalHeight * k);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        const g = new Uint8ClampedArray(w * h);
        for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) | 0;
        res({ data: g, w, h });
      };
      img.onerror = rej;
      img.src = src;
    });
    grays.set(src, p);
  }
  return p;
}
