import { useRef, useState } from 'react';
import type { Calibration, Placed, Product, RoomPhoto } from '../lib/types';
import { pieceSizePx } from '../lib/scale';
import { shadowEllipses, wallShadow, SHADOW_COLOR } from '../lib/shadow';
import { columnsBox, stripTransform, wallColumns } from '../lib/perspective';

export type Mode = 'calibrate' | 'arrange';

interface Props {
  room: RoomPhoto;
  mode: Mode;
  calibrations: Calibration[];
  /** Index of the measuring line being edited. */
  activeCal: number | null;
  onSelectCal: (i: number | null) => void;
  onCalibrationsChange: (c: Calibration[]) => void;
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
  const endDrag = useRef<{ i: number; end: 1 | 2 } | null>(null);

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
      const t = e.target as Element;
      const h = t.closest('[data-end]');
      const ln = t.closest('[data-cal]');
      if (h) {
        const i = +h.getAttribute('data-cal-i')!;
        endDrag.current = { i, end: h.getAttribute('data-end') === '1' ? 1 : 2 };
        p.onSelectCal(i);
      } else if (ln) {
        p.onSelectCal(+ln.getAttribute('data-cal')!);
        return;
      } else {
        if (p.calibrations.length >= 2) return p.onSelectCal(null);
        setDraft({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, inches: 0 });
      }
      svg.current!.setPointerCapture(e.pointerId);
      e.preventDefault();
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
    if (endDrag.current) {
      const { i, end } = endDrag.current;
      const x = clampX(pt.x);
      const y = Math.max(0, Math.min(p.room.height, pt.y));
      p.onCalibrationsChange(p.calibrations.map((c, j) => (j !== i ? c : end === 1 ? { ...c, x1: x, y1: y } : { ...c, x2: x, y2: y })));
      return;
    }
    if (drag.current) p.onMove(drag.current.uid, clampX(pt.x + drag.current.dx), clampY(pt.y + drag.current.dy));
  };
  const onUp = () => {
    if (draft) {
      if (Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 8) {
        p.onCalibrationsChange([...p.calibrations, draft]);
        p.onSelectCal(p.calibrations.length);
      }
      setDraft(null);
    }
    drag.current = null;
    endDrag.current = null;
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
            const size = pieceSizePx(prod, p.aspects[prod.id] ?? 0.6, pl.y, p.calibrations, pl.nudge);
            if (size == null) return null;
            const { w, h } = size;
            const wall = prod.kind === 'wall';
            const angled = wall && !!pl.angle;
            const cols = angled ? wallColumns(p.room, pl.x, pl.y, w, h, pl.angle!) : null;
            const box = cols ? columnsBox(cols) : { x: pl.x - w / 2, y: wall ? pl.y - h / 2 : pl.y - h, w, h };
            const top = box.y;
            const ws = wall ? wallShadow(box.x + box.w / 2, box.y + box.h / 2, box.w, box.h) : null;
            const IH = 1000;
            const IW = IH * (w / h);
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
                <rect className="halo" x={box.x - 6} y={top - 6} width={box.w + 12} height={box.h + 12} rx={8} />
                {cols ? (
                  <>
                    <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="transparent" />
                    {cols.slice(0, -1).map((_, i) => {
                      const t = stripTransform(cols, i, IW, IH);
                      const id = `cp-${pl.uid}-${i}`;
                      return (
                        <g key={i} transform={`matrix(${t.a} ${t.b} ${t.c} ${t.d} ${t.e} ${t.f})`}>
                          <clipPath id={id}>
                            <rect x={t.u0 - 1} y={0} width={i === cols.length - 2 ? t.du + 1 : t.du * 1.6} height={IH} />
                          </clipPath>
                          <image href={prod.cutout} x={0} y={0} width={IW} height={IH} preserveAspectRatio="none" clipPath={`url(#${id})`} />
                        </g>
                      );
                    })}
                  </>
                ) : (
                  <image href={prod.cutout} x={pl.x - w / 2} y={top} width={w} height={h} />
                )}
              </g>
            );
          })}

      {p.mode === 'calibrate' &&
        lines.map((c, i) => {
          const on = i === p.activeCal || c === draft;
          const color = c.inches > 0 ? '#556B2F' : '#C8862E';
          const tag = c.inches > 0 ? `${c.inches}"` : '?';
          return (
            <g key={i} className={`cal-line${on ? ' on' : ''}`} data-cal={c === draft ? undefined : i}>
              {/* wide invisible stroke makes the line easy to tap */}
              <line x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} strokeWidth={lineW * 10} stroke="transparent" />
              <line x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} strokeWidth={lineW * (on ? 3 : 2.2)} stroke="#fff" />
              <line x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} strokeWidth={lineW} stroke={color} />
              {(
                [
                  [c.x1, c.y1, 1],
                  [c.x2, c.y2, 2],
                ] as const
              ).map(([x, y, end]) => (
                <g key={end} data-end={end} data-cal-i={i} className="cal-end">
                  <circle cx={x} cy={y} r={lineW * 9} fill="transparent" />
                  <circle cx={x} cy={y} r={lineW * (on ? 4 : 3)} fill={color} stroke="#fff" strokeWidth={lineW} />
                </g>
              ))}
              <text
                x={Math.max(c.x1, c.x2) + lineW * 7}
                y={(c.y1 + c.y2) / 2}
                fontSize={lineW * 13}
                fill="#fff"
                stroke="#3C2C19"
                strokeWidth={lineW * 0.9}
                paintOrder="stroke"
                dominantBaseline="middle"
              >
                {`Line ${i + 1}: ${tag}`}
              </text>
            </g>
          );
        })}
    </svg>
  );
}
