import type { Placed, Product } from './types';
import type { View } from './perspective';
import { backingGrain, canFloat, frameGrain, pieceInches, ringBand, ringSides, wallRing, wood as woodLook, FACE_IN, DEFAULT_FLOAT, type Pt } from './floatFrame';
import { canFrame, finishLook, matLook, MOULDING_IN } from './pictureFrame';

/**
 * What to draw around a placed wall piece: a Thames floating frame, or a picture frame and mat.
 * Both the on-screen photo (SVG) and the saved picture (canvas) draw from this one list, so they match.
 */
/** blur softens a shape's edges (px, like a Gaussian blur's radius); clip keeps it inside an outline. */
type Soft = { blur?: number; clip?: Pt[] };
export type Shape =
  | ({ k: 'fill'; pts: Pt[]; color: string; alpha?: number } & Soft)
  | ({ k: 'line'; pts: Pt[]; color: string; width: number; alpha?: number; closed?: boolean } & Soft);

export interface FrameDrawing { outer: Pt[]; shapes: Shape[] }

/** Light falls from above: top lightest, bottom darkest. Alphas per side: top, right, bottom, left. */
/** Below this float the space reads as a shadow, not as wood. */
const NARROW_FLOAT_IN = 0.5;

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
  /** Like ring, with a different distance on the top and bottom (an uneven mat). */
  const ringXY = (x: number, y: number) => wallRing(view, pl.x, pl.y, w, h, x * pxPerIn, pl.angle, y * pxPerIn);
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
    // The outer edge line sits just inside the frame's outline, so the face stays exactly 3/8" wide.
    shapes.push({ k: 'line', pts: ring(float + FACE_IN - 0.015), color: look.edge, width: pxPerIn * 0.03, closed: true });
    // The wood panel behind the piece sits deep inside the frame, so it reads much darker than the
    // 3/8" face; otherwise face and float merge into one band that looks twice as thick (Kiramika, Dec 18).
    // A narrow float (1/8") reads as a dark shadow line between piece and frame, with no grain;
    // a wide float (2") shows the deeper wood panel with its grain (Kiramika, Dec 18).
    shapes.push({ k: 'fill', pts: gap, color: look.gap });
    if (float < NARROW_FLOAT_IN) {
      shapes.push({ k: 'fill', pts: gap, color: '#120b07', alpha: 0.85 });
    } else {
      shapes.push({ k: 'fill', pts: gap, color: '#2b1a10', alpha: 0.42 });
      for (const l of backingGrain(gap, pxPerIn, `${pl.uid}-${pl.frame}`)) shapes.push({ k: 'line', pts: l.pts, color: look.grain, width: l.width, alpha: Math.min(1, l.opacity) });
    }
    // The frame's inner wall throws a shadow onto the panel, mostly from the top and left,
    // and a crisp dark line marks where the frame ends and the panel begins.
    softFloatShadows(shapes, ring, gap, pxPerIn, float);
    // Drawn on the face's side of the edge, so the float shows at its full width: 1/8" is a third of the 3/8" face.
    const lineW = Math.max(1, pxPerIn * 0.025);
    shapes.push({ k: 'line', pts: ring(float + lineW / pxPerIn / 2), color: look.edge, width: lineW, closed: true, alpha: 0.95 });
    return { outer, shapes };
  }

  const f = pl.framing;
  if (f && canFrame(prod)) {
    const mat = f.mat ? f.matIn : 0;
    const matY = f.mat ? (f.matInY ?? f.matIn) : 0;
    const outer = ringXY(mat + MOULDING_IN, matY + MOULDING_IN);
    const inner = ringXY(mat, matY);
    const look = finishLook(f.finish);
    // A plain, flat moulding: one color with only a faint lift on the top edge, grain for wood.
    shapes.push({ k: 'fill', pts: outer, color: look.face });
    if (look.kind === 'wood') {
      const grain = frameGrain(outer, inner, pxPerIn, `${pl.uid}-${f.finish}`);
      for (const l of grain.lines) shapes.push({ k: 'line', pts: l.pts, color: look.dark, width: l.width, alpha: l.opacity * 0.8 });
    }
    const sides = ringSides(outer, inner);
    const sh = look.id === 'black' ? shade(0.06, 0.02, 0.05, 0.03) : shade(0.06, 0.03, 0.07, 0.02);
    sides.forEach((pts, i) => shapes.push({ k: 'fill', pts, ...sh[i] }));
    // Mitre joints at the corners.
    const n = outer.length / 2;
    for (const i of [0, n - 1, n, 2 * n - 1]) shapes.push({ k: 'line', pts: [outer[i], inner[i]], color: look.edge, width: pxPerIn * 0.015, alpha: 0.35 });
    shapes.push({ k: 'line', pts: outer, color: look.edge, width: pxPerIn * 0.03, closed: true, alpha: 0.8 });

    if (f.mat && f.float) {
      // Floated: the piece is raised off a backing board, so it casts a soft shadow down and to the right.
      shapes.push({ k: 'fill', pts: inner, color: matLook(f.mat).color });
      softFloatShadows(shapes, ring, inner, pxPerIn, Math.min(mat, matY));
    } else if (f.mat) {
      // A flat mat with a straight cut, no bevel. The frame casts a light shadow onto it from the top.
      shapes.push({ k: 'fill', pts: inner, color: matLook(f.mat).color });
      const t = Math.min(0.25 / Math.min(mat, matY), 0.35);
      shapes.push({ k: 'fill', pts: ringBand(inner, ring(0), 0, 0, t), color: '#000000', alpha: 0.07 });
      shapes.push({ k: 'fill', pts: ringBand(inner, ring(0), 3, 0, t * 0.6), color: '#000000', alpha: 0.035 });
      shapes.push({ k: 'line', pts: ring(0), color: '#000000', width: pxPerIn * 0.015, closed: true, alpha: 0.12 });
    } else {
      shapes.push({ k: 'fill', pts: inner, color: '#f4f2ec' });
    }
    return { outer, shapes };
  }
  return null;
}

/**
 * Shadows for a piece floated inside a frame (Thames or picture frame), drawn soft like real light.
 * The frame's lip shades the top and left of the backing, and the raised piece casts
 * a tight dark shadow at its edge plus a wider, lighter one down and to the right.
 * Everything is blurred and kept inside the frame opening.
 */
function softFloatShadows(shapes: Shape[], ring: (inches: number) => Pt[], inner: Pt[], pxPerIn: number, room: number) {
  const px = (inches: number, min: number) => Math.max(min, inches * pxPerIn);
  const shift = (pts: Pt[], dx: number, dy: number): Pt[] => pts.map(([x, y]) => [x + dx, y + dy]);
  // The frame's lip: a stroke along the opening, nudged down and right, so only its top and left show.
  const lip = px(Math.min(0.12, room * 0.2), 0.8);
  shapes.push({ k: 'line', pts: shift(inner, lip, lip), color: '#000000', width: lip * 2, closed: true, alpha: 0.1, blur: px(0.1, 1), clip: inner });
  // The piece's shadow on the backing.
  const piece = ring(0);
  const far = Math.min(0.28, room * 0.35);
  shapes.push({ k: 'fill', pts: shift(piece, px(far * 0.45, 0.6), px(far, 1.2)), color: '#000000', alpha: 0.16, blur: px(far * 0.7 + 0.05, 1.2), clip: inner });
  shapes.push({ k: 'fill', pts: shift(piece, px(0.02, 0.3), px(0.05, 0.6)), color: '#000000', alpha: 0.22, blur: px(0.04, 0.6), clip: inner });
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
export function paintShapes(ctx: CanvasRenderingContext2D, shapes: Shape[], scale = 1) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of shapes) {
    const soft = s.blur || s.clip;
    if (soft) {
      ctx.save();
      if (s.clip) {
        ctx.beginPath();
        s.clip.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.clip();
      }
      // A canvas blur is measured in canvas pixels, which ignore the current scale.
      if (s.blur && 'filter' in ctx) ctx.filter = `blur(${(s.blur * scale).toFixed(2)}px)`;
    }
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
    if (soft) ctx.restore();
  }
  ctx.restore();
}
