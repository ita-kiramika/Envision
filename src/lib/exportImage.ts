import type { Calibration, Placed, Product, RoomPhoto } from './types';
import { pieceSizePx } from './scale';
import { drawContactShadow, drawWallShadow } from './shadow';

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
    const size = pieceSizePx(prod, img.naturalWidth / img.naturalHeight, p.y, cals, p.nudge);
    if (size == null) continue;
    const { w, h } = size;
    if (prod.kind === 'wall') {
      drawWallShadow(ctx, p.x, p.y, w, h);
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
export async function saveOrShare(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'My space with Kiramika' });
      return;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return;
    }
  }
  downloadBlob(blob, filename);
}
