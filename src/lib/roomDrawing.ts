import type { RoomPhoto } from './types';
import { cornerX, furnitureRects, lineYAt, type Furniture, type RoomScene, type SceneObject } from './roomScene';

/**
 * Draws the customer's room the way the sample rooms look: a clean wall and floor, each thing in
 * the room as a soft flat drawing, and any furniture they added. Things they took out are simply
 * not drawn, so the wall and floor show through. The picture keeps the photo's exact size, so
 * measurements and placed pieces line up the same as on the photo. Runs in the browser.
 */

const images = new Map<string, Promise<HTMLImageElement>>();
function img(src: string) {
  let p = images.get(src);
  if (!p) {
    p = new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = src;
    });
    images.set(src, p);
    if (images.size > 12) images.delete(images.keys().next().value!);
  }
  return p;
}

const INK = 'rgba(74, 63, 53, 0.55)';

function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k));
  return `rgb(${c.join(',')})`;
}

export function objectPath(o: SceneObject, w: number, h: number) {
  const p = new Path2D();
  for (const ring of o.rings) {
    ring.forEach(([x, y], i) => (i ? p.lineTo(x * w, y * h) : p.moveTo(x * w, y * h)));
    p.closePath();
  }
  return p;
}

function linePath(line: [number, number][], w: number, h: number) {
  const p = new Path2D();
  line.forEach(([x, y], i) => (i ? p.lineTo(x * w, y * h) : p.moveTo(x * w, y * h)));
  return p;
}

export interface ComposeInput {
  room: RoomPhoto;
  scene: RoomScene | null;
  /** The photo as a flat drawing (same size), used for how each thing looks. */
  drawn: RoomPhoto | null;
  hidden: ReadonlySet<number>;
  furniture: Furniture[];
  ppiFor: (x: number, y: number) => number;
  /** Leave the furniture out (it's drawn on top while it's being moved). */
  skipFurniture?: boolean;
}

export async function composeRoom(o: ComposeInput): Promise<RoomPhoto> {
  const { width: w, height: h } = o.room;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const lw = Math.max(1.5, Math.max(w, h) / 900);
  const drawn = o.drawn ? await img(o.drawn.src) : await img(o.room.src);

  if (o.scene) {
    const s = o.scene;
    ctx.drawImage(await img(s.shell), 0, 0, w, h);
    // floor: a soft shade along the wall, then the baseboard and a fine line where they meet
    if (s.floor) {
      const fl = linePath(s.floor, w, h);
      const floorArea = new Path2D(fl);
      floorArea.lineTo(w, h);
      floorArea.lineTo(0, h);
      floorArea.closePath();
      const top = Math.min(...s.floor.map((p) => p[1])) * h;
      const g = ctx.createLinearGradient(0, top, 0, top + h * 0.18);
      g.addColorStop(0, 'rgba(0,0,0,0.10)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fill(floorArea);
      const bb = Math.max(lw * 2, o.ppiFor(w / 2, lineYAt(s.floor, w / 2, w, h)!) * 4);
      const base = new Path2D();
      s.floor.forEach(([x, y], i) => (i ? base.lineTo(x * w, y * h - bb) : base.moveTo(x * w, y * h - bb)));
      [...s.floor].reverse().forEach(([x, y]) => base.lineTo(x * w, y * h));
      base.closePath();
      ctx.fillStyle = 'rgba(247, 243, 236, 0.92)';
      ctx.fill(base);
      ctx.strokeStyle = INK;
      ctx.lineWidth = lw;
      ctx.stroke(fl);
      ctx.lineWidth = lw * 0.6;
      ctx.stroke(linePath(s.floor.map(([x, y]) => [x, y - bb / h]), w, h));
    }
    if (s.ceiling) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = lw;
      ctx.stroke(linePath(s.ceiling, w, h));
    }
    const cx = cornerX(s.floor);
    if (cx != null) {
      const x = cx * w;
      ctx.strokeStyle = 'rgba(74, 63, 53, 0.35)';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x, lineYAt(s.ceiling, x, w, h) ?? 0);
      ctx.lineTo(x, lineYAt(s.floor, x, w, h)!);
      ctx.stroke();
    }

    for (const ob of s.objects) {
      if (o.hidden.has(ob.id)) continue;
      const path = objectPath(ob, w, h);
      const [x0, y0, x1, y1] = ob.box;
      if (ob.onFloor && ob.kind !== 'rug' && ob.kind !== 'view') {
        // a soft shadow where it stands
        const rx = ((x1 - x0) * w) / 2, ry = Math.max(lw * 3, (y1 - y0) * h * 0.06);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, 'rgba(0,0,0,0.20)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.save();
        ctx.translate(((x0 + x1) / 2) * w, y1 * h);
        ctx.scale(rx * 1.1, ry);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.clip(path, 'evenodd');
      ctx.drawImage(drawn, 0, 0, w, h);
      ctx.restore();
      if (ob.kind !== 'view') {
        ctx.strokeStyle = shade(ob.color, 0.55);
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = lw;
        ctx.stroke(path);
        ctx.globalAlpha = 1;
      }
    }
  } else {
    ctx.drawImage(drawn, 0, 0, w, h);
  }

  if (!o.skipFurniture) drawFurniture(ctx, o.furniture, o.ppiFor, lw);
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('drawing failed'))), 'image/jpeg', 0.9));
  return { src: URL.createObjectURL(blob), width: w, height: h };
}

export function drawFurniture(ctx: CanvasRenderingContext2D, list: Furniture[], ppiFor: (x: number, y: number) => number, lw: number) {
  for (const f of [...list].sort((a, b) => a.y - b.y)) {
    const ppi = ppiFor(f.x, f.y);
    const rects = furnitureRects(f, ppi);
    if (f.type !== 'shelf') {
      const left = Math.min(...rects.map((r) => r.x)), right = Math.max(...rects.map((r) => r.x + r.w));
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, 'rgba(0,0,0,0.22)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate((left + right) / 2, f.y);
      ctx.scale((right - left) * 0.58, Math.max(lw * 3, ppi * 2.5));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      const r = rects[0];
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(r.x + ppi * 0.5, r.y + r.h, r.w - ppi, ppi * 1.2);
    }
    for (const r of rects) {
      ctx.fillStyle = r.fill;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = r.ink;
      ctx.lineWidth = Math.max(1, lw * 0.7);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }
  }
}

/** A black-and-white mask of the things to take out of the photo, a little bigger than each outline. */
export function removalMask(scene: RoomScene, ids: number[], w: number, h: number): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(6, Math.max(w, h) * 0.012);
  for (const ob of scene.objects) {
    if (!ids.includes(ob.id)) continue;
    const p = objectPath(ob, w, h);
    ctx.fill(p, 'evenodd');
    ctx.stroke(p);
    // shadows and the bit where it touches the floor
    const [x0, , x1, y1] = ob.box;
    if (ob.onFloor) {
      ctx.beginPath();
      ctx.ellipse(((x0 + x1) / 2) * w, y1 * h, ((x1 - x0) * w) / 2 + ctx.lineWidth, ctx.lineWidth * 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
}
