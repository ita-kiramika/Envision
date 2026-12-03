import { useRef, useState } from 'react';
import type { Calibration, Placed, Product, RoomPhoto } from '../lib/types';
import { pieceHeightPx } from '../lib/scale';
import { shadowEllipses, wallShadow, SHADOW_COLOR } from '../lib/shadow';

export type Mode = 'calibrate' | 'arrange';

interface Props {
  room: RoomPhoto;
  mode: Mode;
  calibrations: Calibration[];
  /** Inches the next drawn calibration line represents. */
  pendingInches: number;
  onAddCalibration: (c: Calibration) => void;
  placed: Placed[];
  products: Map<string, Product>;
  /** Natural aspect (w/h) of each product cutout, keyed by product id. */
  aspects: Record<string, number>;
  selected: string | null;
  onSelect: (uid: string | null) => void;
  onMove: (uid: string, x: number, y: number) => void;
}

export function Stage(p: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<Calibration | null>(null);
  const drag = useRef<{ uid: string; dx: number; dy: number } | null>(null);

  const toImage = (e: React.PointerEvent) => {
    const s = svg.current!;
    const pt = s.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    return pt.matrixTransform(s.getScreenCTM()!.inverse());
  };
  const clampX = (x: number) => Math.max(0, Math.min(p.room.width, x));
  const clampY = (y: number) => Math.max(10, Math.min(p.room.height, y));

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = toImage(e);
    if (p.mode === 'calibrate') {
      if (p.calibrations.length >= 2 || p.pendingInches <= 0) return;
      setDraft({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, inches: p.pendingInches });
      svg.current!.setPointerCapture(e.pointerId);
      return;
    }
    const g = (e.target as Element).closest('[data-uid]');
    if (!g) return p.onSelect(null);
    const uid = g.getAttribute('data-uid')!;
    const piece = p.placed.find((x) => x.uid === uid)!;
    drag.current = { uid, dx: piece.x - pt.x, dy: piece.y - pt.y };
    p.onSelect(uid);
    svg.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = toImage(e);
    if (draft) return setDraft({ ...draft, x2: pt.x, y2: pt.y });
    if (drag.current) p.onMove(drag.current.uid, clampX(pt.x + drag.current.dx), clampY(pt.y + drag.current.dy));
  };
  const onUp = () => {
    if (draft) {
      if (Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 8) p.onAddCalibration(draft);
      setDraft(null);
    }
    drag.current = null;
  };
  const onKey = (e: React.KeyboardEvent, uid: string) => {
    const d = e.shiftKey ? 10 : 2;
    const m: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    const v = m[e.key];
    if (!v) return;
    e.preventDefault();
    const piece = p.placed.find((x) => x.uid === uid)!;
    p.onMove(uid, clampX(piece.x + v[0]), clampY(piece.y + v[1]));
  };

  const lineW = Math.max(2, p.room.width / 500);
  const lines = draft ? [...p.calibrations, draft] : p.calibrations;

  return (
    <svg
      ref={svg}
      className={`stage-svg mode-${p.mode}`}
      viewBox={`0 0 ${p.room.width} ${p.room.height}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      role="img"
      aria-label="Your room photo"
    >
      <defs>
        <filter id="kp-blur" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={Math.max(3, p.room.width / 300)} />
        </filter>
      </defs>
      <image href={p.room.src} x={0} y={0} width={p.room.width} height={p.room.height} />

      {p.mode === 'arrange' &&
        [...p.placed]
          // wall pieces behind everything on surfaces; nearer (lower) objects in front
          .sort((a, b) => {
            const wa = p.products.get(a.productId)?.kind === 'wall' ? 0 : 1;
            const wb = p.products.get(b.productId)?.kind === 'wall' ? 0 : 1;
            return wa - wb || a.y - b.y;
          })
          .map((pl) => {
            const prod = p.products.get(pl.productId);
            if (!prod) return null;
            const h = pieceHeightPx(prod.heightIn, pl.y, p.calibrations, pl.nudge);
            if (h == null) return null;
            const w = h * (p.aspects[prod.id] ?? 0.6);
            const wall = prod.kind === 'wall';
            const top = wall ? pl.y - h / 2 : pl.y - h;
            const ws = wall ? wallShadow(pl.x, pl.y, w, h) : null;
            return (
              <g
                key={pl.uid}
                data-uid={pl.uid}
                className={`piece${p.selected === pl.uid ? ' is-selected' : ''}`}
                tabIndex={0}
                role="button"
                aria-label={`${prod.name}. Drag or use arrow keys to move.`}
                onKeyDown={(e) => onKey(e, pl.uid)}
                onFocus={() => p.onSelect(pl.uid)}
              >
                {ws ? (
                  <rect x={ws.x} y={ws.y} width={ws.w} height={ws.h} fill={SHADOW_COLOR} opacity={ws.opacity} filter="url(#kp-blur)" />
                ) : (
                  shadowEllipses(pl.x, pl.y, w).map((s, i) => (
                    <ellipse key={i} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={SHADOW_COLOR} opacity={s.opacity} filter="url(#kp-blur)" />
                  ))
                )}
                <rect className="halo" x={pl.x - w / 2 - 6} y={top - 6} width={w + 12} height={h + 12} rx={8} />
                <image href={prod.cutout} x={pl.x - w / 2} y={top} width={w} height={h} />
              </g>
            );
          })}

      {p.mode === 'calibrate' &&
        lines.map((c, i) => (
          <g key={i} className="cal-line">
            <line x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} strokeWidth={lineW * 2.2} stroke="#fff" />
            <line x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} strokeWidth={lineW} stroke="#556B2F" />
            {[
              [c.x1, c.y1],
              [c.x2, c.y2],
            ].map(([x, y], j) => (
              <circle key={j} cx={x} cy={y} r={lineW * 3} fill="#556B2F" stroke="#fff" strokeWidth={lineW} />
            ))}
            <text x={c.x2 + lineW * 6} y={c.y2} fontSize={lineW * 12} fill="#fff" stroke="#1d1f1a" strokeWidth={lineW * 0.8} paintOrder="stroke">
              {c.inches}"
            </text>
          </g>
        ))}
    </svg>
  );
}
