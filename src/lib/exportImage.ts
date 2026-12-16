import type { Calibration, Placed, Product, RoomPhoto } from './types';
import { pieceSizePx } from './scale';
import { ppiForPiece, type DepthMap } from './depth';
import { columnsBox, stripTransform, wallColumns } from './perspective';
import { drawContactShadow, drawWallShadow } from './shadow';
import { canFloat, frameGrain, frameOutlines, pieceInches, wood as woodLook } from './floatFrame';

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
    const size = pieceSizePx(prod, img.naturalWidth / img.naturalHeight, p.y, cals, p.nudge, ppiForPiece(depth, p.x, p.y, cals));
    if (size == null) continue;
    const { w, h } = size;
    const aspect = img.naturalWidth / img.naturalHeight;
    const frame = prod.kind === 'wall' && p.frame && canFloat(prod, aspect)
      ? frameOutlines(room, p.x, p.y, w, h, w / pieceInches(prod, aspect).w, p.angle, p.float)
      : null;
    if (frame) {
      const xs = frame.outer.map((q) => q[0]);
      const ys = frame.outer.map((q) => q[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      drawWallShadow(ctx, (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0);
      const look = woodLook(p.frame!);
      const poly = (pts: [number, number][]) => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
      };
      const pxPerIn = w / pieceInches(prod, aspect).w;
      poly(frame.outer);
      ctx.fillStyle = look.face;
      ctx.fill();
      const grain = frameGrain(frame.outer, frame.gap, pxPerIn, `${p.uid}-${p.frame}`);
      ctx.save();
      ctx.strokeStyle = look.grain;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const l of grain.lines) {
        ctx.beginPath();
        l.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.globalAlpha = l.opacity;
        ctx.lineWidth = l.width;
        ctx.stroke();
      }
      for (const sd of grain.sides) {
        poly(sd.pts);
        ctx.globalAlpha = sd.opacity;
        ctx.fillStyle = sd.color;
        ctx.fill();
      }
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = look.edge;
      ctx.lineWidth = pxPerIn * 0.025;
      for (const [a, b] of grain.miters) {
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
      ctx.restore();
      poly(frame.outer);
      ctx.lineWidth = pxPerIn * 0.06;
      ctx.strokeStyle = look.edge;
      ctx.stroke();
      poly(frame.gap);
      ctx.fillStyle = look.gap;
      ctx.fill();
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
