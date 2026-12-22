import type { Placed, Product } from './types';
import { frameDrawing, paintShapes } from './frameDraw';
import { addIn, canFloat, pieceInches } from './floatFrame';
import { canFrame, framingAddWH } from './pictureFrame';
import { loadImage } from './exportImage';

/** The frame part of a placed piece: a Thames float (frame + float) or a frame and mat (framing). */
export type ArFrame = Pick<Placed, 'frame' | 'float' | 'framing'>;

/** True when a frame or mat is chosen that this piece can have. */
export function hasFrame(p: Product, f: ArFrame, aspect?: number): boolean {
  return (!!f.frame && canFloat(p, aspect)) || (!!f.framing && canFrame(p));
}

/** The framed piece's outside size in inches. */
export function framedInches(p: Product, f: ArFrame, aspect?: number): { w: number; h: number } {
  const s = pieceInches(p, aspect);
  if (f.framing && canFrame(p) && !(f.frame && canFloat(p, aspect))) {
    const d = framingAddWH(f.framing);
    return { w: s.w + d.w, h: s.h + d.h };
  }
  const add = f.frame && canFloat(p, aspect) ? addIn(f.float) : 0;
  return { w: s.w + add, h: s.h + add };
}

/**
 * Draws the piece in its frame, straight on, as a PNG for the phone's AR viewer. Uses the same
 * drawing as the photo, so the frame in AR matches the one they picked.
 */
export async function renderArCard(p: Product, f: ArFrame, aspect: number, maxSide = 2000): Promise<{ blob: Blob; w: number; h: number }> {
  const img = await loadImage(p.cutout);
  const a = img.naturalWidth / img.naturalHeight || aspect;
  const piece = pieceInches(p, a);
  const out = framedInches(p, f, a);
  const ppi = Math.min(40, maxSide / Math.max(out.w, out.h));
  const W = Math.round(out.w * ppi);
  const H = Math.round(out.h * ppi);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const w = piece.w * ppi;
  const h = piece.h * ppi;
  const pl: Placed = { uid: `ar-${p.id}`, productId: p.id, x: W / 2, y: H / 2, nudge: 0, angle: 0, ...f };
  const frame = frameDrawing({ width: W, height: H }, pl, p, a, w, h);
  if (frame) paintShapes(ctx, frame.shapes, 1);
  ctx.drawImage(img, W / 2 - w / 2, H / 2 - h / 2, w, h);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('card failed'))), 'image/png'));
  return { blob, w: out.w, h: out.h };
}

/** Sends the framed card to the photo tool, which keeps it for two hours. Returns its id. */
export async function uploadArCard(server: string, card: { blob: Blob; w: number; h: number }): Promise<string> {
  const fd = new FormData();
  fd.append('w', card.w.toFixed(2));
  fd.append('h', card.h.toFixed(2));
  fd.append('image', card.blob, 'card.png');
  const r = await fetch(`${server}/api/ar/card`, { method: 'POST', body: fd });
  if (!r.ok) throw new Error(`card ${r.status}`);
  return (await r.json()).id as string;
}

export const arCardUrl = (server: string, id: string, ext: 'glb' | 'usdz') => `${server}/api/ar/card/${id}.${ext}`;
