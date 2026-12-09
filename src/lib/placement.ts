// Where new pieces go, and where tabletop pieces settle. No imports, so it's easy to test.

export interface Box { x: number; y: number; w: number; h: number }

/** A piece's box at (x, y): wall pieces are centred on y, tabletop pieces stand on it. */
export const boxAt = (x: number, y: number, w: number, h: number, wall: boolean): Box => ({ x: x - w / 2, y: wall ? y - h / 2 : y - h, w, h });

const overlaps = (a: Box, b: Box, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * Where a new piece goes: on its line (the same row as the last wall piece, or the same surface as
 * the last tabletop piece), at the first spot outward from `pref.x` where it doesn't touch a piece
 * already there. A full row of wall pieces tries higher rows, then lower ones. Tabletop pieces stay on
 * their surface. When nothing fits, the piece goes where it was asked to.
 */
export function findSpot(
  size: { w: number; h: number },
  wall: boolean,
  pref: { x: number; y: number },
  taken: Box[],
  room: { width: number; height: number },
): { x: number; y: number } {
  const gap = Math.max(6, size.w * 0.08);
  const step = Math.max(4, size.w / 4);
  const minX = size.w / 2, maxX = room.width - size.w / 2;
  // Wall pieces: this row, then rows above (nearer eye level is rarely below), then below.
  const rows = [pref.y];
  if (wall) {
    const dy = size.h / 2;
    for (let j = 1; j <= 8; j++) rows.push(pref.y - j * dy);
    for (let j = 1; j <= 8; j++) rows.push(pref.y + j * dy);
  }
  for (const y of rows) {
    const top = wall ? y - size.h / 2 : y - size.h;
    const bottom = wall ? y + size.h / 2 : y;
    if (top < 0 || bottom > room.height) continue;
    for (let k = 0; k <= (2 * room.width) / step; k++) {
      const x = pref.x + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step; // 0, +1, -1, +2, -2 ... steps
      if (x < minX || x > maxX) continue;
      if (!taken.some((t) => overlaps(boxAt(x, y, size.w, size.h, wall), t, gap))) return { x, y };
    }
  }
  return pref;
}

/**
 * Long level edges in the photo near x (table tops, shelves, counters), in image px, strongest
 * first. Reads a small grey copy of the photo (gray, gw x gh). An edge counts when most of the
 * columns across the band agree on it, so a picture frame or a shadow doesn't.
 */
export function surfaceLines(
  gray: ArrayLike<number>,
  gw: number,
  gh: number,
  room: { width: number; height: number },
  cx: number,
  halfW: number,
  range: [number, number] = [0, 1],
): { y: number; strength: number }[] {
  const k = gw / room.width;
  const x0 = Math.max(0, Math.floor((cx - halfW) * k));
  const x1 = Math.min(gw - 1, Math.ceil((cx + halfW) * k));
  if (x1 - x0 < 2) return [];
  const y0 = Math.max(1, Math.floor(range[0] * gh)), y1 = Math.min(gh - 2, Math.ceil(range[1] * gh));
  const score = new Float32Array(gh);
  for (let y = y0; y <= y1; y++) {
    let sum = 0, strong = 0;
    for (let x = x0; x <= x1; x++) {
      const d = Math.abs(gray[(y + 1) * gw + x] - gray[(y - 1) * gw + x]);
      sum += d;
      if (d > 16) strong++;
    }
    const frac = strong / (x1 - x0 + 1);
    score[y] = frac >= 0.6 ? frac * (sum / (x1 - x0 + 1)) : 0;
  }
  const near = Math.max(2, Math.round(gh * 0.03));
  const peaks: { y: number; s: number }[] = [];
  for (let y = y0; y <= y1; y++) {
    if (!score[y]) continue;
    let best = true;
    for (let j = Math.max(y0, y - near); j <= Math.min(y1, y + near); j++) if (score[j] > score[y] || (score[j] === score[y] && j < y)) best = false;
    if (best) peaks.push({ y, s: score[y] });
  }
  return peaks.sort((a, b) => b.s - a.s).map((p) => ({ y: (p.y + 0.5) / k, strength: p.s }));
}

/**
 * The surface a new tabletop piece should stand on: the highest of the strong level edges in the
 * lower part of the photo. A table or shelf top sits above the line where the floor meets the wall.
 */
export function pickSurface(lines: { y: number; strength: number }[]): number | null {
  if (!lines.length) return null;
  const top = lines[0].strength;
  return Math.min(...lines.filter((l) => l.strength >= 0.4 * top).map((l) => l.y));
}

/** The nearest surface line within `tol` image px of y, or y itself. */
export function snapToLine(y: number, lines: number[], tol: number): number {
  let best = y, d = tol;
  for (const l of lines) if (Math.abs(l - y) <= d) { best = l; d = Math.abs(l - y); }
  return best;
}
