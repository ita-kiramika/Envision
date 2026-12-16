import { useEffect } from 'react';
import type { Placed, Product } from '../lib/types';
import { frameDrawing, outlineBox } from '../lib/frameDraw';
import { canFloat, pointsAttr, type Wood } from '../lib/floatFrame';
import { canFrame, type Framing } from '../lib/pictureFrame';
import { wallShadow, SHADOW_COLOR } from '../lib/shadow';
import { FrameChooser } from './FrameChooser';
import { FramingChooser } from './FramingChooser';

interface Props {
  placed: Placed;
  product: Product;
  aspect?: number;
  onFrame: (wood: Wood | undefined, float?: number) => void;
  onFraming: (f: Framing | undefined) => void;
  onClose: () => void;
}

/**
 * A framed piece shown large on a plain wall, straight on, so the frame, mat and float are easy to see.
 * Not to scale with the room: the photo shows the true size.
 */
export function FrameCloseup({ placed, product, aspect = 0.6, onFrame, onFraming, onClose }: Props) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  // Drawn at a fixed size, centred on 0,0. The view box then fits whatever the frame adds.
  const w = 1000;
  const h = w / aspect;
  const pl: Placed = { ...placed, x: 0, y: 0, angle: 0 };
  const frame = frameDrawing({ width: 4000, height: 4000 }, pl, product, aspect, w, h);
  const box = frame ? outlineBox(frame.outer) : { x: -w / 2, y: -h / 2, w, h };
  const pad = 0.16 * Math.max(box.w, box.h);
  const vb = { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad };
  const ws = wallShadow(box.x + box.w / 2, box.y + box.h / 2, box.w, box.h);

  return (
    <div className="modal closeup-modal" role="dialog" aria-modal="true" aria-labelledby="fc-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card closeup">
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <div className="closeup-view">
          <svg viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} role="img" aria-label={`${product.name}, framed, shown large`}>
            <defs>
              <radialGradient id="fc-wall" cx="50%" cy="35%" r="75%">
                <stop offset="0" stopColor="#F4EFE7" />
                <stop offset="1" stopColor="#E3DACC" />
              </radialGradient>
              <filter id="fc-blur" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation={ws.blur} />
              </filter>
            </defs>
            <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="url(#fc-wall)" />
            <rect x={ws.x} y={ws.y} width={ws.w} height={ws.h} fill={SHADOW_COLOR} opacity={ws.opacity} filter="url(#fc-blur)" />
            {frame?.shapes.map((sh, i) =>
              sh.k === 'fill' ? (
                <polygon key={i} points={pointsAttr(sh.pts)} fill={sh.color} fillOpacity={sh.alpha} />
              ) : sh.closed ? (
                <polygon key={i} points={pointsAttr(sh.pts)} fill="none" stroke={sh.color} strokeWidth={sh.width} strokeOpacity={sh.alpha} strokeLinejoin="miter" />
              ) : (
                <polyline key={i} points={pointsAttr(sh.pts)} fill="none" stroke={sh.color} strokeWidth={sh.width} strokeOpacity={sh.alpha} strokeLinecap="round" strokeLinejoin="round" />
              ),
            )}
            <image href={product.cutout} x={-w / 2} y={-h / 2} width={w} height={h} />
          </svg>
        </div>
        <div className="closeup-side">
          <p className="eyebrow">{product.artist}</p>
          <h2 id="fc-title">{product.name}</h2>
          <p className="note small">Shown large so you can see the frame up close. Close this to see it at its true size on your wall.</p>
          {canFloat(product, aspect) && <FrameChooser product={product} aspect={aspect} wood={placed.frame} float={placed.float} onChange={onFrame} />}
          {canFrame(product) && <FramingChooser product={product} aspect={aspect} framing={placed.framing} onChange={onFraming} />}
        </div>
      </div>
    </div>
  );
}
