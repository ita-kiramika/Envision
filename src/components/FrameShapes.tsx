import { pointsAttr } from '../lib/floatFrame';
import type { Shape } from '../lib/frameDraw';

/** Draws a frame's shapes in SVG. Soft shapes (shadows) get their own blur and clip. */
export function FrameShapes({ shapes, id }: { shapes: Shape[]; id: string }) {
  const safe = id.replace(/[^\w-]/g, '_');
  return (
    <>
      {shapes.map((sh, i) => {
        const el =
          sh.k === 'fill' ? (
            <polygon points={pointsAttr(sh.pts)} fill={sh.color} fillOpacity={sh.alpha} />
          ) : sh.closed ? (
            <polygon points={pointsAttr(sh.pts)} fill="none" stroke={sh.color} strokeWidth={sh.width} strokeOpacity={sh.alpha} strokeLinejoin="miter" />
          ) : (
            <polyline points={pointsAttr(sh.pts)} fill="none" stroke={sh.color} strokeWidth={sh.width} strokeOpacity={sh.alpha} strokeLinecap="round" strokeLinejoin="round" />
          );
        if (!sh.blur && !sh.clip) return <g key={i}>{el}</g>;
        const clip = `${safe}-c${i}`;
        const blur = `${safe}-b${i}`;
        return (
          <g key={i} clipPath={sh.clip ? `url(#${clip})` : undefined}>
            <defs>
              {sh.clip && (
                <clipPath id={clip}>
                  <polygon points={pointsAttr(sh.clip)} />
                </clipPath>
              )}
              {sh.blur && (
                <filter id={blur} x="-25%" y="-25%" width="150%" height="150%">
                  <feGaussianBlur stdDeviation={sh.blur} />
                </filter>
              )}
            </defs>
            <g filter={sh.blur ? `url(#${blur})` : undefined}>{el}</g>
          </g>
        );
      })}
    </>
  );
}
