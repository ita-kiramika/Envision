/** Pure helpers for the on-photo piece controls: resize and turn handles, and where the toolbar goes. */

export const NUDGE_MIN = -30;
export const NUDGE_MAX = 30;
export const ANGLE_MAX = 60;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export const clampNudge = (n: number) => clamp(Math.round(n), NUDGE_MIN, NUDGE_MAX);

/**
 * New size fine-tune after dragging the resize handle.
 * The piece grows or shrinks around its anchor (the base centre for objects, the centre for wall pieces),
 * by how much farther the pointer is from the anchor than when the drag started.
 * minDist keeps small pieces from jumping: the drag is measured as if the handle
 * started at least that far from the anchor (same units as the points).
 */
export function resizeNudge(
  anchor: { x: number; y: number },
  start: { x: number; y: number },
  now: { x: number; y: number },
  startNudge: number,
  minDist = 0,
): number {
  const d0 = Math.hypot(start.x - anchor.x, start.y - anchor.y);
  if (d0 < 1 && minDist < 1) return startNudge;
  const d1 = Math.hypot(now.x - anchor.x, now.y - anchor.y);
  const base = Math.max(d0, minDist);
  const ratio = Math.max(0.05, (base + (d1 - d0)) / base);
  return clampNudge(((1 + startNudge / 100) * ratio - 1) * 100);
}

/**
 * Where the resize handle sits for a piece's box: its bottom-right corner, or, for a piece too small
 * to grab around the handle, pushed out along the same diagonal so the handle stays clear of the piece.
 * u is one screen pixel in image px; clear is how far (screen px) the corner should be from the centre.
 */
export function cornerHandle(box: { x: number; y: number; w: number; h: number }, u: number, clear = 28): { x: number; y: number } {
  const hx = box.w / 2, hy = box.h / 2;
  const d = Math.hypot(hx, hy);
  const need = clear * u;
  if (d >= need) return { x: box.x + box.w, y: box.y + box.h };
  if (d < 1e-6) return { x: box.x + need / Math.SQRT2, y: box.y + need / Math.SQRT2 };
  const s = need / d;
  return { x: box.x + hx + hx * s, y: box.y + hy + hy * s };
}

/** New wall angle after dragging the turn handle sideways by dx screen pixels. */
export function dragAngle(startAngle: number, dxScreen: number): number {
  return clamp(Math.round(startAngle + dxScreen * 0.35), -ANGLE_MAX, ANGLE_MAX);
}

/**
 * Where to put the toolbar for a selected piece, in px inside the photo area.
 * Above the piece when it fits, otherwise below it, otherwise along the top edge.
 * Always kept inside the area.
 */
export function barPlace(
  piece: { left: number; top: number; right: number; bottom: number },
  area: { w: number; h: number },
  bar: { w: number; h: number },
  gap = 10,
  below = 0,
): { left: number; top: number; side: 'above' | 'below' | 'inside' } {
  const cx = (piece.left + piece.right) / 2;
  const left = clamp(cx - bar.w / 2, 4, Math.max(4, area.w - bar.w - 4));
  const above = piece.top - gap - bar.h;
  if (above >= 4) return { left, top: above, side: 'above' };
  const under = piece.bottom + gap + below;
  if (under + bar.h <= area.h - 4) return { left, top: under, side: 'below' };
  return { left, top: 4, side: 'inside' };
}

/** Short words for the size fine-tune. */
export function nudgeWords(n: number): string {
  if (!n) return 'Listed size';
  return `${n > 0 ? '+' : ''}${n}%`;
}

/**
 * Where the measuring magnifier goes, in stage px, for a finger at `at`: centred above the
 * finger, or beside it (on the roomier side) when there's no room above. Kept on the photo.
 */
export function loupeBox(
  at: { x: number; y: number },
  view: { ox: number; oy: number; w: number; h: number },
  r: number,
  gap: number,
): { left: number; top: number } {
  let left: number, top: number;
  if (at.y - view.oy >= 2 * r + gap) {
    left = at.x - r;
    top = at.y - 2 * r - gap;
  } else {
    left = at.x - view.ox > view.w / 2 ? at.x - 2 * r - gap : at.x + gap;
    top = at.y - r;
  }
  left = Math.max(view.ox, Math.min(view.ox + view.w - 2 * r, left));
  top = Math.max(view.oy, Math.min(view.oy + view.h - 2 * r, top));
  return { left, top };
}
