import type { Placed, Product } from './types';
import type { View } from './perspective';
import { canFloat, frameGrain, pieceInches, ringBand, ringSides, wallRing, wood as woodLook, FACE_IN, DEFAULT_FLOAT, type Pt } from './floatFrame';
import { canFrame, finishLook, matLook, MOULDING_IN } from './pictureFrame';

/**
 * What to draw around a placed wall piece: a Thames floating frame, or a picture frame and mat.
 * Both the on-screen photo (SVG) and the saved picture (canvas) draw from this one list, so they match.
 */
export type Shape =
  | { k: 'fill'; pts: Pt[]; color: string; alpha?: number }
  | { k: 'line'; pts: Pt[]; color: string; width: number; alpha?: number; closed?: boolean };

export interface FrameDrawing { outer: Pt[]; shapes: Shape[] }

/** Light falls from above: top lightest, bottom darkest. Alphas per side: top, right, bottom, left. */
const shade = (top: number, right: number, bottom: number, left: number) => [
  { color: '#ffffff', alpha: top },
  { color: '#000000', alpha: right },
  { color: '#000000', alpha: bottom },
  { color: '#ffffff', alpha: left },
];

export function frameDrawing(view: View, pl: Placed, prod: Product, aspect: number, w: number, h: number): FrameDrawing | null {
  if (prod.kind !== 'wall') return null;
  const pxPerIn = w / pieceInches(prod, aspect).w;
  const ring = (inches: number) => wallRing(view, pl.x, pl.y, w, h, inches * pxPerIn, pl.angle);
  const shapes: Shape[] = [];

  if (pl.frame && canFloat(prod, aspect)) {
    const float = pl.float ?? DEFAULT_FLOAT;
    const outer = ring(float + FACE_IN);
    const gap = ring(float);
    const look = woodLook(pl.frame);
    shapes.push({ k: 'fill', pts: outer, color: look.face });
    const grain = frameGrain(outer, gap, pxPerIn, `${pl.uid}-${pl.frame}`);
    for (const l of grain.lines) shapes.push({ k: 'line', pts: l.pts, color: look.grain, width: l.width, alpha: l.opacity });
    for (const sd of grain.sides) shapes.push({ k: 'fill', pts: sd.pts, color: sd.color, alpha: sd.opacity });
    for (const [a, b] of grain.miters) shapes.push({ k: 'line', pts: [a, b], color: look.edge, width: pxPerIn * 0.025, alpha: 0.7 });
    shapes.push({ k: 'line', pts: outer, color: look.edge, width: pxPerIn * 0.06, closed: true });
    shapes.push({ k: 'fill', pts: gap, color: look.gap });
    pieceShadow(shapes, ring, pxPerIn, float);
    return { outer, shapes };
  }

  const f = pl.framing;
  if (f && canFrame(prod)) {
    const mat = f.mat ? f.matIn : 0;
    const outer = ring(mat + MOULDING_IN);
    const inner = ring(mat);
    const look = finishLook(f.finish);
    // The frame's face, shaded by side, with grain for wood or a shine line for metal.
    shapes.push({ k: 'fill', pts: outer, color: look.face });
    if (look.kind === 'wood') {
      const grain = frameGrain(outer, inner, pxPerIn, `${pl.uid}-${f.finish}`);
      for (const l of grain.lines) shapes.push({ k: 'line', pts: l.pts, color: look.dark, width: l.width, alpha: l.opacity * 0.8 });
    }
    const sides = ringSides(outer, inner);
    const sh = look.kind === 'metal' ? shade(0.3, 0.12, 0.26, 0.14) : look.id === 'black' ? shade(0.12, 0.05, 0.1, 0.06) : shade(0.1, 0.06, 0.14, 0.04);
    sides.forEach((pts, i) => shapes.push({ k: 'fill', pts, ...sh[i] }));
    if (look.kind === 'metal') {
      for (let i = 0; i < 4; i++) {
        shapes.push({ k: 'fill', pts: ringBand(outer, inner, i, 0.28, 0.4), color: look.light, alpha: 0.75 });
        shapes.push({ k: 'fill', pts: ringBand(outer, inner, i, 0.72, 0.86), color: look.dark, alpha: 0.45 });
      }
    } else {
      // A narrow inner lip, like a real moulding's step down to the art.
      for (let i = 0; i < 4; i++) shapes.push({ k: 'fill', pts: ringBand(outer, inner, i, 0.78, 1), color: look.dark, alpha: look.id === 'black' ? 0.5 : 0.18 });
    }
    // Mitre joints at the corners.
    const n = outer.length / 2;
    for (const i of [0, n - 1, n, 2 * n - 1]) shapes.push({ k: 'line', pts: [outer[i], inner[i]], color: look.edge, width: pxPerIn * 0.02, alpha: 0.6 });
    shapes.push({ k: 'line', pts: outer, color: look.edge, width: pxPerIn * 0.04, closed: true, alpha: 0.9 });

    if (f.mat && f.float) {
      // Floated: the piece is raised off a backing board, so it casts a soft shadow down and to the right.
      shapes.push({ k: 'fill', pts: inner, color: matLook(f.mat).color });
      const t = Math.min(0.3 / mat, 0.4);
      shapes.push({ k: 'fill', pts: ringBand(inner, ring(0), 0, 0, t), color: '#000000', alpha: 0.09 });
      shapes.push({ k: 'fill', pts: ringBand(inner, ring(0), 3, 0, t * 0.6), color: '#000000', alpha: 0.04 });
      pieceShadow(shapes, ring, pxPerIn, mat);
    } else if (f.mat) {
      const m = matLook(f.mat).color;
      const bevel = ring(0.14);
      shapes.push({ k: 'fill', pts: inner, color: m });
      // The frame's lip casts a soft shadow onto the mat, mostly from the top.
      const t = Math.min(0.3 / mat, 0.4);
      shapes.push({ k: 'fill', pts: ringBand(inner, bevel, 0, 0, t), color: '#000000', alpha: 0.1 });
      shapes.push({ k: 'fill', pts: ringBand(inner, bevel, 3, 0, t * 0.6), color: '#000000', alpha: 0.05 });
      shapes.push({ k: 'fill', pts: ringBand(inner, bevel, 1, 0, t * 0.6), color: '#000000', alpha: 0.04 });
      // The cut bevel: a thin bright edge around the window, darker on the sides facing away from the light.
      shapes.push({ k: 'fill', pts: bevel, color: '#fffefb' });
      const piece = ring(0);
      const bs = ringSides(bevel, piece);
      shapes.push({ k: 'fill', pts: bs[2], color: '#000000', alpha: 0.05 });
      shapes.push({ k: 'fill', pts: bs[1], color: '#000000', alpha: 0.03 });
      shapes.push({ k: 'fill', pts: bs[0], color: '#000000', alpha: 0.08 });
    } else {
      shapes.push({ k: 'fill', pts: inner, color: '#f4f2ec' });
    }
    return { outer, shapes };
  }
  return null;
}

/**
 * A soft shadow under a piece that sits raised inside its frame, falling down and a little right.
 * room is the space around the piece in inches, so the shadow never spills onto the frame.
 */
function pieceShadow(shapes: Shape[], ring: (inches: number) => Pt[], pxPerIn: number, room: number) {
  // At least a pixel or two, so a narrow 1/8" float still shows depth on a small photo.
  const dx = Math.min(pxPerIn * 0.06, Math.max(0.8, pxPerIn * room * 0.4));
  const dy = Math.min(pxPerIn * 0.12, Math.max(1.5, pxPerIn * room * 0.8));
  const blur = Math.max(room * 0.6, 1.5 / pxPerIn);
  const shift = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [x + dx, y + dy]);
  for (const [grow, alpha] of [[0.3, 0.05], [0.18, 0.07], [0.08, 0.1], [0, 0.14]] as const) {
    shapes.push({ k: 'fill', pts: shift(ring(Math.min(grow, blur))), color: '#000000', alpha });
  }
}

/** The bounding box of a frame outline. */
export function outlineBox(pts: Pt[]) {
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Draw the shapes on a canvas (used for the saved picture). */
export function paintShapes(ctx: CanvasRenderingContext2D, shapes: Shape[]) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of shapes) {
    ctx.beginPath();
    s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.globalAlpha = s.alpha ?? 1;
    if (s.k === 'fill') {
      ctx.closePath();
      ctx.fillStyle = s.color;
      ctx.fill();
    } else {
      if (s.closed) ctx.closePath();
      ctx.lineJoin = s.closed ? 'miter' : 'round';
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.stroke();
    }
  }
  ctx.restore();
}
