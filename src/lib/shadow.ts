/** Shared shadow geometry so the live SVG and the exported image match. */
export function shadowEllipses(x: number, y: number, pieceW: number) {
  const fw = pieceW * 0.62;
  return [
    { cx: x + fw * 0.04, cy: y, rx: fw * 0.62, ry: Math.max(4, fw * 0.11), blur: Math.max(3, fw * 0.06), opacity: 0.42 },
    { cx: x, cy: y, rx: fw * 0.5, ry: Math.max(2, fw * 0.04), blur: Math.max(1.5, fw * 0.02), opacity: 0.55 },
  ];
}

export const SHADOW_COLOR = '#140e0a';

export function drawContactShadow(ctx: CanvasRenderingContext2D, x: number, y: number, pieceW: number) {
  for (const e of shadowEllipses(x, y, pieceW)) {
    ctx.save();
    ctx.filter = `blur(${e.blur}px)`;
    ctx.globalAlpha = e.opacity;
    ctx.fillStyle = SHADOW_COLOR;
    ctx.beginPath();
    ctx.ellipse(e.cx, e.cy, e.rx, e.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** Wall pieces: a soft shadow down and to the right of the frame. */
export function wallShadow(cx: number, cy: number, w: number, h: number) {
  const off = Math.max(2, Math.min(w, h) * 0.025);
  return { x: cx - w / 2 + off, y: cy - h / 2 + off * 1.6, w, h, blur: Math.max(3, Math.min(w, h) * 0.03), opacity: 0.35 };
}

export function drawWallShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number) {
  const s = wallShadow(cx, cy, w, h);
  ctx.save();
  ctx.filter = `blur(${s.blur}px)`;
  ctx.globalAlpha = s.opacity;
  ctx.fillStyle = SHADOW_COLOR;
  ctx.fillRect(s.x, s.y, s.w, s.h);
  ctx.restore();
}
