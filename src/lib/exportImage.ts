import type { Calibration, Placed, Product, RoomPhoto } from './types';
import { pieceSizePx } from './scale';
import { ppiForPieceOrGuess, type DepthMap, type SizeGuess } from './depth';
import { columnsBox, stripTransform, wallColumns } from './perspective';
import { drawContactShadow, drawWallShadow } from './shadow';
import { frameDrawing, outlineBox, paintShapes } from './frameDraw';

const imgCache = new Map<string, Promise<HTMLImageElement>>();
export function loadImage(src: string): Promise<HTMLImageElement> {
  if (!imgCache.has(src)) {
    imgCache.set(
      src,
      new Promise((res, rej) => {
        const i = new Image();
        i.crossOrigin = 'anonymous';
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = src;
      }),
    );
  }
  return imgCache.get(src)!;
}

/** Render the arrangement to a JPEG blob at the photo's own resolution (capped). */
export async function renderArrangement(
  room: RoomPhoto,
  placed: Placed[],
  products: Map<string, Product>,
  cals: Calibration[],
  maxSide = 2400,
  depth: DepthMap | null = null,
  guess: SizeGuess | null = null,
): Promise<Blob> {
  const k = Math.min(1, maxSide / Math.max(room.width, room.height));
  const c = document.createElement('canvas');
  c.width = Math.round(room.width * k);
  c.height = Math.round(room.height * k);
  const ctx = c.getContext('2d')!;
  ctx.scale(k, k);
  ctx.drawImage(await loadImage(room.src), 0, 0, room.width, room.height);

  for (const p of [...placed].sort((a, b) => (products.get(a.productId)?.kind === 'wall' ? -1 : 0) - (products.get(b.productId)?.kind === 'wall' ? -1 : 0) || a.y - b.y)) {
    const prod = products.get(p.productId);
    if (!prod) continue;
    const img = await loadImage(prod.cutout);
    const size = pieceSizePx(prod, img.naturalWidth / img.naturalHeight, p.y, cals, p.nudge, ppiForPieceOrGuess(depth, p.x, p.y, cals, guess));
    if (size == null) continue;
    const { w, h } = size;
    const aspect = img.naturalWidth / img.naturalHeight;
    const frame = frameDrawing(room, p, prod, aspect, w, h);
    if (frame) {
      const b = outlineBox(frame.outer);
      drawWallShadow(ctx, b.x + b.w / 2, b.y + b.h / 2, b.w, b.h);
      paintShapes(ctx, frame.shapes, k);
    }
    if (prod.kind === 'wall' && p.angle) {
      const cols = wallColumns(room, p.x, p.y, w, h, p.angle);
      const b = columnsBox(cols);
      if (!frame) drawWallShadow(ctx, b.x + b.w / 2, b.y + b.h / 2, b.w, b.h);
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      for (let i = 0; i < cols.length - 1; i++) {
        const t = stripTransform(cols, i, iw, ih);
        ctx.save();
        ctx.transform(t.a, t.b, t.c, t.d, t.e, t.f);
        ctx.beginPath();
        ctx.rect(t.u0 - 1, 0, i === cols.length - 2 ? t.du + 1 : t.du * 1.6, ih); // overlap into the next slice hides seams
        ctx.clip();
        ctx.drawImage(img, 0, 0, iw, ih);
        ctx.restore();
      }
    } else if (prod.kind === 'wall') {
      if (!frame) drawWallShadow(ctx, p.x, p.y, w, h);
      ctx.drawImage(img, p.x - w / 2, p.y - h / 2, w, h);
    } else {
      drawContactShadow(ctx, p.x, p.y, w);
      ctx.drawImage(img, p.x - w / 2, p.y - h, w, h);
    }
  }

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('export failed'))), 'image/jpeg', 0.9));
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Phones: open the share sheet so the picture can go straight to Photos or a message.
 * Elsewhere (or if sharing is refused): download the file.
 */
/** Phones get the share sheet, computers a download. Says which happened, or 'cancelled'. */
export async function saveOrShare(blob: Blob, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'My space with Kiramika' });
      return 'shared';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}
