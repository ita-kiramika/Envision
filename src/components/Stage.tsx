import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Calibration, Placed, Product, RoomPhoto } from '../lib/types';
import { pieceSizePx } from '../lib/scale';
import { ppiForPiece, type DepthMap } from '../lib/depth';
import { shadowEllipses, wallShadow, SHADOW_COLOR } from '../lib/shadow';
import { canFloat, pointsAttr, type Wood } from '../lib/floatFrame';
import { frameDrawing, outlineBox } from '../lib/frameDraw';
import { canFrame, type Framing } from '../lib/pictureFrame';
import { columnsBox, stripTransform, wallColumns } from '../lib/perspective';
import { barPlace, cornerHandle, loupeBox, clampNudge, dragAngle, nudgeWords, resizeNudge } from '../lib/handles';
import { PieceBar } from './PieceBar';

export type Mode = 'calibrate' | 'arrange';

interface Props {
  room: RoomPhoto;
  mode: Mode;
  calibrations: Calibration[];
  /** How far each part of the photo is, so pieces shrink as they move back. */
  depth?: DepthMap | null;
  /** Index of the measuring line being edited. */
  activeCal: number | null;
  onSelectCal: (i: number | null) => void;
  onCalibrationsChange: (c: Calibration[]) => void;
  /** A piece was let go after being moved. */
  onDrop?: (uid: string) => void;
  placed: Placed[];
  products: Map<string, Product>;
  /** Natural aspect (w/h) of each product cutout, keyed by product id. */
  aspects: Record<string, number>;
  selected: string | null;
  onSelect: (uid: string | null) => void;
  onMove: (uid: string, x: number, y: number) => void;
  onNudge?: (uid: string, pct: number) => void;
  onAngle?: (uid: string, deg: number) => void;
  onAutoAngle?: (uid: string) => Promise<number | undefined>;
  onRemove?: (uid: string) => void;
  onFrame?: (uid: string, wood: Wood | undefined, float?: number) => void;
  onFraming?: (uid: string, f: Framing | undefined) => void;
  onDetails?: (productId: string) => void;
  /** Open a piece at true size in the phone's AR viewer (only on phones that can). */
  onInRoom?: (productId: string) => void;
  /** Show a framed piece large on its own, to see the frame up close. */
  onCloseup?: (uid: string) => void;
}

/** How far in the photo can zoom. */
const ZOOM_MAX = 5;
type Zoom = { s: number; x: number; y: number };

type Grab =
  | { kind: 'move'; uid: string; dx: number; dy: number }
  | { kind: 'size'; uid: string; anchor: { x: number; y: number }; start: { x: number; y: number }; n0: number; min: number }
  | { kind: 'turn'; uid: string; sx: number; a0: number }
  | { kind: 'pan'; cx: number; cy: number; moved: boolean };

export function Stage(p: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<Calibration | null>(null);
  // Where the finger is while drawing or moving a measuring line, for the magnifier.
  const [loupe, setLoupe] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<Grab | null>(null);
  const [dragging, setDragging] = useState(false);
  // Screen layout of the photo: image px per screen px, and where the photo sits in the stage.
  const [view, setView] = useState({ k: 1, ox: 0, oy: 0, w: 0, h: 0 });
  const measure = () => {
    const s = svg.current;
    const m = s?.getScreenCTM();
    const host = s?.parentElement;
    if (!s || !m || !host) return;
    const r = host.getBoundingClientRect();
    const next = { k: 1 / m.a, ox: m.e - r.left - host.clientLeft, oy: m.f - r.top - host.clientTop, w: p.room.width * m.a, h: p.room.height * m.a };
    setView((v) => (Math.abs(v.k - next.k) < 1e-6 && Math.abs(v.ox - next.ox) < 0.5 && Math.abs(v.oy - next.oy) < 0.5 ? v : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const s = svg.current;
    if (!s) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(s);
    if (s.parentElement) ro.observe(s.parentElement);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.room.width, p.room.height]);
  const endDrag = useRef<{ i: number; end: 1 | 2 } | null>(null);

  // Zoom: s is how far in, x and y the top left of the part of the photo in view (image px).
  const W = p.room.width;
  const H = p.room.height;
  const [zoom, setZoomState] = useState<Zoom>({ s: 1, x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  const setZoom = (z: Zoom) => {
    const sc = Math.min(ZOOM_MAX, Math.max(1, z.s));
    const vw = W / sc;
    const vh = H / sc;
    const next = sc <= 1.001 ? { s: 1, x: 0, y: 0 } : { s: sc, x: Math.min(W - vw, Math.max(0, z.x)), y: Math.min(H - vh, Math.max(0, z.y)) };
    zoomRef.current = next;
    setZoomState(next);
  };
  useEffect(() => setZoom({ s: 1, x: 0, y: 0 }), [p.room.src, W, H]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Zoom to scale ns, keeping the image point (ix, iy) where it is on screen. */
  const zoomAround = (ns: number, ix: number, iy: number, shiftX = 0, shiftY = 0) => {
    const z = zoomRef.current;
    const n = Math.min(ZOOM_MAX, Math.max(1, ns));
    setZoom({ s: n, x: ix - ((ix - z.x) * z.s) / n - shiftX, y: iy - ((iy - z.y) * z.s) / n - shiftY });
  };
  const zoomStep = (f: number) => {
    const z = zoomRef.current;
    zoomAround(z.s * f, z.x + W / z.s / 2, z.y + H / z.s / 2);
  };
  // Full screen: the photo fills the window, for a closer look on a phone.
  const [full, setFull] = useState(false);
  useEffect(() => {
    const host = svg.current?.parentElement;
    host?.classList.toggle('stage-full', full);
    document.documentElement.classList.toggle('stage-full-on', full);
    if (!full) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', k);
    return () => {
      window.removeEventListener('keydown', k);
      host?.classList.remove('stage-full');
      document.documentElement.classList.remove('stage-full-on');
    };
  }, [full]);
  // Fingers on the photo, for pinching.
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; mx: number; my: number } | null>(null);
  const pinched = useRef(false);
  const clientToImage = (cx: number, cy: number) => {
    const s = svg.current!;
    const pt = s.createSVGPoint();
    pt.x = cx;
    pt.y = cy;
    return pt.matrixTransform(s.getScreenCTM()!.inverse());
  };
  const imgPerScreen = () => 1 / (svg.current?.getScreenCTM()?.a || 1);
  // Trackpad pinch (sent as ctrl + wheel) zooms; two-finger scrolling moves around once zoomed in.
  useEffect(() => {
    const s = svg.current;
    if (!s) return;
    const onWheel = (e: WheelEvent) => {
      const z = zoomRef.current;
      if (e.ctrlKey) {
        e.preventDefault();
        const pt = clientToImage(e.clientX, e.clientY);
        zoomAround(z.s * Math.exp(-e.deltaY * 0.01), pt.x, pt.y);
      } else if (z.s > 1) {
        e.preventDefault();
        const k = imgPerScreen();
        setZoom({ ...z, x: z.x + e.deltaX * k, y: z.y + e.deltaY * k });
      }
    };
    s.addEventListener('wheel', onWheel, { passive: false });
    return () => s.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, H]);

  /** Where a placed piece is drawn, in image px. */
  const geom = (pl: Placed) => {
    const prod = p.products.get(pl.productId);
    if (!prod) return null;
    const size = pieceSizePx(prod, p.aspects[prod.id] ?? 0.6, pl.y, p.calibrations, pl.nudge, ppiForPiece(p.depth, pl.x, pl.y, p.calibrations));
    if (size == null) return null;
    const { w, h } = size;
    const wall = prod.kind === 'wall';
    const cols = wall && pl.angle ? wallColumns(p.room, pl.x, pl.y, w, h, pl.angle) : null;
    let box = cols ? columnsBox(cols) : { x: pl.x - w / 2, y: wall ? pl.y - h / 2 : pl.y - h, w, h };
    const aspect = p.aspects[prod.id] ?? 0.6;
    const frame = wall ? frameDrawing(p.room, pl, prod, aspect, w, h) : null;
    if (frame) box = outlineBox(frame.outer);
    return { prod, w, h, wall, cols, box, frame };
  };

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
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) {
      // A second finger: stop whatever the first was doing and pinch instead.
      const [a, b] = [...ptrs.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      pinched.current = true;
      drag.current = null;
      endDrag.current = null;
      setDraft(null);
      setLoupe(null);
      setDragging(false);
      svg.current!.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (ptrs.current.size > 2 || pinched.current) return;
    const pt = toImage(e);
    if (p.mode === 'calibrate') {
      const t = e.target as Element;
      const h = t.closest('[data-end]');
      const ln = t.closest('[data-cal]');
      if (h) {
        const i = +h.getAttribute('data-cal-i')!;
        const end = h.getAttribute('data-end') === '1' ? 1 : 2;
        endDrag.current = { i, end };
        const c = p.calibrations[i];
        setLoupe(end === 1 ? { x: c.x1, y: c.y1 } : { x: c.x2, y: c.y2 });
        p.onSelectCal(i);
      } else if (ln) {
        p.onSelectCal(+ln.getAttribute('data-cal')!);
        return;
      } else {
        if (p.calibrations.length >= 2) return p.onSelectCal(null);
        setDraft({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, inches: 0 });
        setLoupe({ x: pt.x, y: pt.y });
      }
      svg.current!.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    const t = e.target as Element;
    const g = t.closest('[data-uid]');
    if (!g) {
      if (zoomRef.current.s <= 1) return p.onSelect(null);
      // Zoomed in: dragging the photo moves around it; a tap still clears the selection.
      drag.current = { kind: 'pan', cx: e.clientX, cy: e.clientY, moved: false };
      svg.current!.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    const uid = g.getAttribute('data-uid')!;
    const piece = p.placed.find((x) => x.uid === uid)!;
    const handle = t.closest('[data-handle]')?.getAttribute('data-handle');
    if (handle === 'size') drag.current = { kind: 'size', uid, anchor: { x: piece.x, y: piece.y }, start: { x: pt.x, y: pt.y }, n0: piece.nudge, min: 140 * view.k };
    else if (handle === 'turn') drag.current = { kind: 'turn', uid, sx: e.clientX, a0: piece.angle ?? 0 };
    else drag.current = { kind: 'move', uid, dx: piece.x - pt.x, dy: piece.y - pt.y };
    p.onSelect(uid);
    setDragging(true);
    svg.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const prev = pinch.current;
      const k = imgPerScreen();
      const at = clientToImage(prev.mx, prev.my);
      const z = zoomRef.current;
      const ns = Math.min(ZOOM_MAX, Math.max(1, z.s * (prev.d > 0 ? d / prev.d : 1)));
      zoomAround(ns, at.x, at.y, ((mx - prev.mx) * k * z.s) / ns, ((my - prev.my) * k * z.s) / ns);
      pinch.current = { d, mx, my };
      return;
    }
    if (pinched.current) return;
    const pt = toImage(e);
    if (draft) {
      setLoupe({ x: pt.x, y: pt.y });
      return setDraft({ ...draft, x2: pt.x, y2: pt.y });
    }
    if (endDrag.current) {
      const { i, end } = endDrag.current;
      const x = clampX(pt.x);
      const y = Math.max(0, Math.min(p.room.height, pt.y));
      setLoupe({ x, y });
      p.onCalibrationsChange(p.calibrations.map((c, j) => (j !== i ? c : end === 1 ? { ...c, x1: x, y1: y } : { ...c, x2: x, y2: y })));
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') {
      const dx = e.clientX - d.cx;
      const dy = e.clientY - d.cy;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      const k = imgPerScreen();
      const z = zoomRef.current;
      setZoom({ ...z, x: z.x - dx * k, y: z.y - dy * k });
      drag.current = { ...d, cx: e.clientX, cy: e.clientY, moved: true };
      return;
    }
    if (d.kind === 'move') p.onMove(d.uid, clampX(pt.x + d.dx), clampY(pt.y + d.dy));
    else if (d.kind === 'size') p.onNudge?.(d.uid, resizeNudge(d.anchor, d.start, pt, d.n0, d.min));
    else p.onAngle?.(d.uid, dragAngle(d.a0, e.clientX - d.sx));
  };
  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size < 2) pinch.current = null;
    if (pinched.current) {
      if (ptrs.current.size === 0) pinched.current = false;
      return;
    }
    if (drag.current?.kind === 'pan') {
      if (!drag.current.moved) p.onSelect(null);
      drag.current = null;
      return;
    }
    if (draft) {
      if (Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 8) {
        p.onCalibrationsChange([...p.calibrations, draft]);
        p.onSelectCal(p.calibrations.length);
      }
      setDraft(null);
    }
    if (drag.current?.kind === 'move') p.onDrop?.(drag.current.uid);
    drag.current = null;
    endDrag.current = null;
    setLoupe(null);
    setDragging(false);
  };
  const onKey = (e: React.KeyboardEvent, uid: string) => {
    const cur = p.placed.find((x) => x.uid === uid)!;
    if ((e.key === 'Delete' || e.key === 'Backspace') && p.onRemove) {
      e.preventDefault();
      return p.onRemove(uid);
    }
    if ((e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') && p.onNudge) {
      e.preventDefault();
      return p.onNudge(uid, clampNudge(cur.nudge + (e.key === '+' || e.key === '=' ? 3 : -3)));
    }
    const d = e.shiftKey ? 10 : 2;
    const m: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    const v = m[e.key];
    if (!v) return;
    e.preventDefault();
    const piece = p.placed.find((x) => x.uid === uid)!;
    p.onMove(uid, clampX(piece.x + v[0]), clampY(piece.y + v[1]));
  };

  const lineW = Math.max(2, p.room.width / 500) / zoom.s;
  const u = view.k; // one screen pixel, in image px

  const sel = p.mode === 'arrange' && !dragging ? p.placed.find((x) => x.uid === p.selected) : undefined;
  const selGeom = sel ? geom(sel) : null;
  const barRef = useRef<HTMLDivElement>(null);
  const [barSize, setBarSize] = useState({ w: 280, h: 96 });
  // How far the person has dragged the controls box away from its spot by the piece.
  const [barOff, setBarOff] = useState({ dx: 0, dy: 0 });
  useEffect(() => setBarOff({ dx: 0, dy: 0 }), [p.selected]);
  useLayoutEffect(() => {
    const b = barRef.current;
    if (b && (Math.abs(b.offsetWidth - barSize.w) > 1 || Math.abs(b.offsetHeight - barSize.h) > 1)) setBarSize({ w: b.offsetWidth, h: b.offsetHeight });
  });
  let barPos: { left: number; top: number } | null = null;
  if (sel && selGeom) {
    const b = selGeom.box;
    const k = 1 / u;
    // Place it within the part of the photo in view, so zooming in doesn't push it over the piece.
    const zx = zoom.x * k;
    const zy = zoom.y * k;
    const place = barPlace(
      { left: b.x * k - zx, top: b.y * k - zy, right: (b.x + b.w) * k - zx, bottom: (b.y + b.h) * k - zy },
      { w: view.w / zoom.s, h: view.h / zoom.s },
      barSize,
      14,
      selGeom.wall ? 48 : 16,
    );
    barPos = { left: place.left + zx + view.ox, top: place.top + zy + view.oy };
    const area = barRef.current?.offsetParent as HTMLElement | null | undefined;
    if (area) {
      const maxL = Math.max(0, area.clientWidth - barSize.w);
      const maxT = Math.max(0, area.clientHeight - barSize.h);
      barPos = {
        left: Math.min(maxL, Math.max(0, barPos.left + barOff.dx)),
        top: Math.min(maxT, Math.max(0, barPos.top + barOff.dy)),
      };
    }
  }
  const moveBar = (dx: number, dy: number) => setBarOff((o) => ({ dx: o.dx + dx, dy: o.dy + dy }));
  const lines = draft ? [...p.calibrations, draft] : p.calibrations;

  return (
    <>
    <svg
      ref={svg}
      className={`stage-svg mode-${p.mode}${zoom.s > 1 ? ' zoomed' : ''}`}
      viewBox={`${zoom.x} ${zoom.y} ${W / zoom.s} ${H / zoom.s}`}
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
            const gm = geom(pl);
            if (!gm) return null;
            const { prod, w, h, wall, cols, box, frame } = gm;
            const top = frame ? pl.y - h / 2 : box.y;
            const on = p.selected === pl.uid;
            const ws = wall ? wallShadow(box.x + box.w / 2, box.y + box.h / 2, box.w, box.h) : null;
            const IH = 1000;
            const IW = IH * (w / h);
            return (
              <g
                key={pl.uid}
                data-uid={pl.uid}
                className={`piece${on ? ' is-selected' : ''}`}
                tabIndex={0}
                role="button"
                aria-label={`${prod.name}. Drag or use arrow keys to move, plus or minus to resize, Delete to remove.`}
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
                <rect className="halo" x={box.x - 6} y={box.y - 6} width={box.w + 12} height={box.h + 12} rx={8} />
                {frame && (
                  <g className="float-frame" aria-hidden="true">
                    {frame.shapes.map((sh, i) =>
                      sh.k === 'fill' ? (
                        <polygon key={i} points={pointsAttr(sh.pts)} fill={sh.color} fillOpacity={sh.alpha} />
                      ) : sh.closed ? (
                        <polygon key={i} points={pointsAttr(sh.pts)} fill="none" stroke={sh.color} strokeWidth={sh.width} strokeOpacity={sh.alpha} strokeLinejoin="miter" />
                      ) : (
                        <polyline key={i} points={pointsAttr(sh.pts)} fill="none" stroke={sh.color} strokeWidth={sh.width} strokeOpacity={sh.alpha} strokeLinecap="round" strokeLinejoin="round" />
                      ),
                    )}
                  </g>
                )}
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
                {on && !dragging && p.onNudge && (
                  <g data-handle="size" className="handle" role="img" aria-label="Resize handle: drag to make it bigger or smaller">
                    {(() => {
                      const c = cornerHandle(box, u);
                      return (
                        <>
                          <circle cx={c.x} cy={c.y} r={u * 22} fill="transparent" />
                          <circle cx={c.x} cy={c.y} r={u * 11} className="handle-dot" strokeWidth={u * 2} />
                          <path d={resizeIcon(c.x, c.y, u)} className="handle-icon" strokeWidth={u * 1.8} />
                        </>
                      );
                    })()}
                  </g>
                )}
                {on && !dragging && wall && p.onAngle && (
                  <g data-handle="turn" className="handle turn" role="img" aria-label="Turn handle: drag sideways to match an angled wall">
                    <line x1={box.x + box.w / 2} y1={box.y + box.h} x2={box.x + box.w / 2} y2={box.y + box.h + u * 30} className="handle-stem" strokeWidth={u * 2} />
                    <circle cx={box.x + box.w / 2} cy={box.y + box.h + u * 30} r={u * 22} fill="transparent" />
                    <circle cx={box.x + box.w / 2} cy={box.y + box.h + u * 30} r={u * 11} className="handle-dot" strokeWidth={u * 2} />
                    <path d={turnIcon(box.x + box.w / 2, box.y + box.h + u * 30, u)} className="handle-icon" strokeWidth={u * 1.8} />
                  </g>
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
    <div className="zoom-ctl" role="group" aria-label="Zoom the photo">
      <button onClick={() => zoomStep(1.6)} disabled={zoom.s >= ZOOM_MAX} aria-label="Zoom in" title="Zoom in (or pinch)">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
      <button onClick={() => zoomStep(1 / 1.6)} disabled={zoom.s <= 1} aria-label="Zoom out" title="Zoom out">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12h14" /></svg>
      </button>
      {zoom.s > 1 && (
        <button className="zc-fit" onClick={() => setZoom({ s: 1, x: 0, y: 0 })} aria-label="Show the whole photo" title="Show the whole photo">
          Fit
        </button>
      )}
      <button onClick={() => setFull((f) => !f)} aria-pressed={full} aria-label={full ? 'Exit full screen' : 'Enlarge the photo to full screen'} title={full ? 'Exit full screen' : 'Enlarge the photo'}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          {full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
        </svg>
      </button>
    </div>
    {loupe && p.mode === 'calibrate' && view.w > 0 && <Loupe at={loupe} room={p.room} lines={lines} view={view} />}
    {sel && selGeom && barPos && (
      <PieceBar
        ref={barRef}
        style={{ left: barPos.left, top: barPos.top }}
        product={selGeom.prod}
        placed={sel}
        sizeWords={nudgeWords(sel.nudge)}
        onNudge={p.onNudge ? (n) => p.onNudge!(sel.uid, clampNudge(n)) : undefined}
        onAutoAngle={selGeom.wall && p.onAutoAngle ? () => p.onAutoAngle!(sel.uid) : undefined}
        onStraight={selGeom.wall && p.onAngle && sel.angle ? () => p.onAngle!(sel.uid, 0) : undefined}
        onDetails={p.onDetails ? () => p.onDetails!(selGeom.prod.id) : undefined}
        onInRoom={p.onInRoom ? () => p.onInRoom!(selGeom.prod.id) : undefined}
        onRemove={p.onRemove ? () => p.onRemove!(sel.uid) : undefined}
        onFrame={p.onFrame && canFloat(selGeom.prod, p.aspects[selGeom.prod.id]) ? (w, f) => p.onFrame!(sel.uid, w, f) : undefined}
        onFraming={p.onFraming && canFrame(selGeom.prod) ? (f) => p.onFraming!(sel.uid, f) : undefined}
        aspect={p.aspects[selGeom.prod.id]}
        onClose={() => p.onSelect(null)}
        onMoveBy={moveBar}
        onCloseup={p.onCloseup && selGeom.frame ? () => p.onCloseup!(sel.uid) : undefined}
      />
    )}
    </>
  );
}

/**
 * A round magnifier that follows the finger while measuring, set above it (or to the side
 * near the top of the photo) so the finger never hides the spot being lined up.
 */
function Loupe({ at, room, lines, view }: {
  at: { x: number; y: number };
  room: RoomPhoto;
  lines: Calibration[];
  view: { k: number; ox: number; oy: number; w: number; h: number };
}) {
  const R = 64; // screen px
  const Z = 3; // how much it magnifies
  const { left, top } = loupeBox({ x: at.x / view.k + view.ox, y: at.y / view.k + view.oy }, view, R, 36);
  const half = (R * view.k) / Z;
  return (
    <div className="loupe" style={{ left, top, width: 2 * R, height: 2 * R }} aria-hidden="true">
      <svg viewBox={`${at.x - half} ${at.y - half} ${2 * half} ${2 * half}`} width={2 * R} height={2 * R}>
        <image href={room.src} x={0} y={0} width={room.width} height={room.height} />
        {lines.map((c, i) => (
          <line key={i} x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} stroke="#C8862E" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        ))}
        <path
          d={`M${at.x - half} ${at.y}H${at.x - half * 0.25}M${at.x + half * 0.25} ${at.y}H${at.x + half}M${at.x} ${at.y - half}V${at.y - half * 0.25}M${at.x} ${at.y + half * 0.25}V${at.y + half}`}
          stroke="#fff"
          strokeWidth={3}
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={`M${at.x - half} ${at.y}H${at.x - half * 0.25}M${at.x + half * 0.25} ${at.y}H${at.x + half}M${at.x} ${at.y - half}V${at.y - half * 0.25}M${at.x} ${at.y + half * 0.25}V${at.y + half}`}
          stroke="#3C2C19"
          strokeWidth={1.2}
          vectorEffect="non-scaling-stroke"
        />
        <circle cx={at.x} cy={at.y} r={half * 0.06} fill="#C8862E" stroke="#fff" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

/** Two small arrows pointing out from the corner, drawn around (x, y). */
function resizeIcon(x: number, y: number, u: number) {
  const a = 4.5 * u;
  const t = 2.5 * u;
  return `M${x - a} ${y - a}L${x + a} ${y + a}M${x - a} ${y - a + t}V${y - a}H${x - a + t}M${x + a} ${y + a - t}V${y + a}H${x + a - t}`;
}

/** A left and right arrow, for turning a wall piece. */
function turnIcon(x: number, y: number, u: number) {
  const a = 5.5 * u;
  const t = 2.5 * u;
  return `M${x - a} ${y}H${x + a}M${x - a + t} ${y - t}L${x - a} ${y}L${x - a + t} ${y + t}M${x + a - t} ${y - t}L${x + a} ${y}L${x + a - t} ${y + t}`;
}
