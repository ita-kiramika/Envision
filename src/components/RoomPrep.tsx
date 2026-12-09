import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { RoomPhoto } from '../lib/types';
import {
  FINISHES,
  FURNITURE,
  FURNITURE_ORDER,
  furnitureBox,
  furnitureRects,
  lineYAt,
  listed,
  SMALL,
  thingLabels,
  type Finish,
  type Furniture,
  type FurnitureType,
  type RoomScene,
} from '../lib/roomScene';

export type SceneState = 'loading' | 'ready' | 'failed' | 'off';

interface Props {
  room: RoomPhoto;
  /** What to show: the drawing (without the added furniture, which is drawn live on top) or the photo. */
  picture: RoomPhoto;
  look: 'photo' | 'drawing';
  /** Whether the clean drawing can be chosen at all. */
  canDraw?: boolean;
  onLook: (l: 'photo' | 'drawing') => void;
  drawingBusy: boolean;
  scene: RoomScene | null;
  sceneState: SceneState;
  hidden: number[];
  setHidden: (ids: number[]) => void;
  photoOut: number[];
  lastPhotoOut: number[] | null;
  onTakeOutPhoto: (ids: number[]) => void;
  onUndoPhoto: () => void;
  busy: string | null;
  error: string | null;
  furniture: Furniture[];
  setFurniture: (f: Furniture[]) => void;
  ppiFor: (x: number, y: number) => number;
  onTouchUp: () => void;
  onRetry?: () => void;
  onDone: () => void;
}

const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * The step before adding pieces: choose a clean drawing of the room or the photo itself, take
 * things out, and (in the drawing) add simple furniture for pieces to sit on. Every action is a
 * plain button in the panel, so the whole step works with a keyboard or a screen reader; tapping
 * things in the picture is a shortcut for the same buttons.
 */
export function RoomPrep(p: Props) {
  const { room, scene, look } = p;
  const w = room.width, h = room.height;
  const [hot, setHot] = useState<number | null>(null);
  const [selF, setSelF] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ uid: string; dx: number; dy: number } | null>(null);
  const rows = useRef(new Map<number, HTMLButtonElement>());

  const things = useMemo(() => (scene ? listed(scene).filter((o) => o.area >= SMALL) : []), [scene]);
  const labels = useMemo(() => thingLabels(things), [things]);
  const movable = things.filter((o) => o.kind === 'thing' || o.kind === 'rug');
  const fixtures = things.filter((o) => o.kind === 'fixture');
  const drawingLook = look === 'drawing';
  const out = new Set(drawingLook ? p.hidden : p.photoOut);

  const toggle = (id: number) => {
    const name = labels.get(id) ?? 'That';
    if (drawingLook) {
      const isOut = p.hidden.includes(id);
      p.setHidden(isOut ? p.hidden.filter((x) => x !== id) : [...p.hidden, id]);
      setStatus(isOut ? `${name} is back in.` : `${name} is out.`);
    } else if (!p.photoOut.includes(id) && !p.busy) {
      p.onTakeOutPhoto([id]);
    }
  };

  const svgPoint = (e: { clientX: number; clientY: number }) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: pt.x, y: pt.y };
  };

  const addFurniture = (type: FurnitureType) => {
    const n = p.furniture.length;
    const x = w * (0.5 + ((n % 3) - (n % 3 === 2 ? 3 : 0)) * 0.22);
    const floor = scene ? lineYAt(scene.floor, x, w, h) : null;
    const y = Math.min(h * 0.98, floor != null && floor > h * 0.3 ? floor + h * 0.01 : h * 0.86);
    const f: Furniture = { uid: uid(), type, finish: 'oak', x, y };
    p.setFurniture([...p.furniture, f]);
    setSelF(f.uid);
    setStatus(`${FURNITURE[type].name} added. Drag it, or use the arrow keys on it, to move it.`);
  };
  const moveF = (id: string, x: number, y: number) =>
    p.setFurniture(p.furniture.map((f) => (f.uid === id ? { ...f, x: Math.min(w, Math.max(0, x)), y: Math.min(h, Math.max(h * 0.1, y)) } : f)));
  const removeF = (id: string) => {
    const f = p.furniture.find((x) => x.uid === id);
    p.setFurniture(p.furniture.filter((x) => x.uid !== id));
    if (f) setStatus(`${FURNITURE[f.type].name} removed.`);
    setSelF(null);
  };
  const keyF = (e: KeyboardEvent, f: Furniture) => {
    const step = p.ppiFor(f.x, f.y) * (e.shiftKey ? 6 : 1);
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (d[e.key]) {
      e.preventDefault();
      moveF(f.uid, f.x + d[e.key][0], f.y + d[e.key][1]);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      removeF(f.uid);
    }
  };

  const lw = Math.max(2, Math.max(w, h) / 450);
  // Picking things from a list only works on the drawing. On the photo, people circle what to take out.
  const sceneMsg = !drawingLook
    ? null
    : p.sceneState === 'loading'
      ? 'Finding the things in your room…'
      : p.sceneState === 'failed'
        ? p.canDraw
          ? "We couldn't pick out the things in your room this time. You can still use the drawing or your photo, and circle anything you'd like gone."
          : "We couldn't pick out the things in your room this time. You can still circle anything you'd like gone."
        : null;

  return (
    <main className="wrap">
      <section className="stage prep-stage">
        <svg
          ref={svg}
          className="stage-svg"
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={drawingLook ? 'A drawing of your room' : 'Your room photo'}
          onPointerMove={(e: PointerEvent<SVGSVGElement>) => {
            const d = drag.current;
            if (!d) return;
            const pt = svgPoint(e);
            moveF(d.uid, pt.x - d.dx, pt.y - d.dy);
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onPointerDown={(e) => e.target === svg.current && setSelF(null)}
        >
          <image href={p.picture.src} x={0} y={0} width={w} height={h} />
          {scene && drawingLook && (
            <g aria-hidden="true">
              {things.map((o) => {
                const isOut = out.has(o.id);
                const d = o.rings.map((r) => 'M' + r.map(([x, y]) => `${(x * w).toFixed(1)},${(y * h).toFixed(1)}`).join('L') + 'Z').join('');
                return (
                  <path
                    key={o.id}
                    d={d}
                    fillRule="evenodd"
                    className={`prep-thing${isOut ? ' out' : ''}${hot === o.id ? ' hot' : ''}`}
                    strokeWidth={lw}
                    onPointerEnter={() => setHot(o.id)}
                    onPointerLeave={() => setHot((x) => (x === o.id ? null : x))}
                    onClick={() => {
                      if (drawingLook) toggle(o.id);
                      else {
                        setHot(o.id);
                        rows.current.get(o.id)?.focus();
                      }
                    }}
                  />
                );
              })}
            </g>
          )}
          {drawingLook &&
            [...p.furniture].sort((a, b) => a.y - b.y).map((f) => {
              const ppi = p.ppiFor(f.x, f.y);
              const box = furnitureBox(f, ppi);
              const name = FURNITURE[f.type].name;
              return (
                <g
                  key={f.uid}
                  className={`prep-furniture${selF === f.uid ? ' on' : ''}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`${name}, ${FINISHES[f.finish].name.toLowerCase()}. Use the arrow keys to move it, or Delete to remove it.`}
                  onFocus={() => setSelF(f.uid)}
                  onKeyDown={(e) => keyF(e, f)}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture?.(e.pointerId);
                    const pt = svgPoint(e);
                    drag.current = { uid: f.uid, dx: pt.x - f.x, dy: pt.y - f.y };
                    setSelF(f.uid);
                  }}
                >
                  {f.type !== 'shelf' && (
                    <ellipse cx={f.x} cy={f.y} rx={box.w * 0.55} ry={Math.max(lw * 2, ppi * 2.2)} className="prep-shadow" />
                  )}
                  {furnitureRects(f, ppi).map((r, i) => (
                    <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} stroke={r.ink} strokeWidth={Math.max(1, lw * 0.5)} />
                  ))}
                  <rect className="prep-furniture-box" x={box.x - lw * 2} y={box.y - lw * 2} width={box.w + lw * 4} height={box.h + lw * 4} strokeWidth={lw} />
                </g>
              );
            })}
        </svg>
        {(p.busy || p.drawingBusy) && (
          <div className="prep-busy" role="status">
            {p.busy ?? 'Drawing your room…'}
          </div>
        )}
      </section>

      <aside className="side">
        {p.canDraw && (
        <div className="card">
          <h2>Get your room ready</h2>
          <fieldset className="look-pick">
            <legend>How should your room look?</legend>
            <label className={`look-card${drawingLook ? ' on' : ''}`}>
              <input type="radio" name="look" checked={drawingLook} onChange={() => p.onLook('drawing')} />
              <span>
                <b>A clean drawing</b>
                <span className="note small">Easiest to change. Take things out in one tap and add furniture.</span>
              </span>
            </label>
            <label className={`look-card${!drawingLook ? ' on' : ''}`}>
              <input type="radio" name="look" checked={!drawingLook} onChange={() => p.onLook('photo')} />
              <span>
                <b>My photo</b>
                <span className="note small">Looks just like your room. Taking things out takes a few seconds each.</span>
              </span>
            </label>
          </fieldset>
        </div>
        )}

        <div className="card">
          <h2>Tidy up</h2>
          {sceneMsg && <p className="note small">{sceneMsg}</p>}
          {drawingLook && p.sceneState === 'failed' && p.onRetry && (
            <button className="btn quiet" onClick={p.onRetry}>
              Try again
            </button>
          )}
          {drawingLook && p.sceneState === 'ready' && !things.length && <p className="note small">We didn't spot anything to take out.</p>}
          {drawingLook && movable.length > 0 && (
            <>
              <p className="note small" id="tidy-help">
                {drawingLook ? 'Take out anything you won\'t keep. You can put it back any time. You can also tap things in the picture.' : 'Take out anything you won\'t keep. Each one takes a few seconds.'}
              </p>
              <ul className="prep-list" aria-describedby="tidy-help">
                {movable.map((o) => (
                  <ThingRow key={o.id} id={o.id} name={labels.get(o.id)!} isOut={out.has(o.id)} {...rowProps()} />
                ))}
              </ul>
              {drawingLook && (
                <div className="row wrapgap">
                  <button className="btn small" disabled={movable.every((o) => out.has(o.id))} onClick={() => { p.setHidden([...new Set([...p.hidden, ...movable.map((o) => o.id)])]); setStatus('Everything is out. The empty room is ready.'); }}>
                    Take everything out
                  </button>
                  <button className="link" disabled={!p.hidden.length} onClick={() => { p.setHidden([]); setStatus('Everything is back in.'); }}>
                    Put everything back
                  </button>
                </div>
              )}
            </>
          )}
          {drawingLook && fixtures.length > 0 && (
            <details className="prep-more">
              <summary>Windows, doors and other parts of the room ({fixtures.length})</summary>
              <ul className="prep-list">
                {fixtures.map((o) => (
                  <ThingRow key={o.id} id={o.id} name={labels.get(o.id)!} isOut={out.has(o.id)} {...rowProps()} />
                ))}
              </ul>
            </details>
          )}
          {!drawingLook && p.lastPhotoOut && (
            <button className="link" onClick={p.onUndoPhoto} disabled={!!p.busy}>
              Undo the last one
            </button>
          )}
          {!drawingLook && (
            <>
              <p className="note small">Circle anything you'd like gone, and we'll take it out of your photo. You can skip this if your room is ready.</p>
              <button className="btn" onClick={p.onTouchUp}>
                Circle what to take out
              </button>
            </>
          )}
          {p.error && (
            <p className="error" role="alert">
              {p.error}
            </p>
          )}
        </div>

        {drawingLook && (
          <div className="card">
            <h2>Add furniture</h2>
            <p className="note small">Something to set your pieces on. Each one is drawn at its real size.</p>
            <div className="prep-add">
              {FURNITURE_ORDER.map((t) => (
                <button key={t} className="chip" onClick={() => addFurniture(t)} aria-label={`Add a ${FURNITURE[t].name.toLowerCase()}, ${FURNITURE[t].size}`}>
                  {FURNITURE[t].name}
                </button>
              ))}
            </div>
            {p.furniture.length > 0 && (
              <ul className="prep-list">
                {p.furniture.map((f) => (
                  <li key={f.uid} className={selF === f.uid ? 'on' : ''}>
                    <span className="prep-name">{FURNITURE[f.type].name}</span>
                    <span className="prep-finish" role="group" aria-label={`${FURNITURE[f.type].name} colour`}>
                      {(Object.keys(FINISHES) as Finish[]).map((k) => (
                        <button
                          key={k}
                          className="swatch"
                          style={{ background: FINISHES[k].fill }}
                          aria-pressed={f.finish === k}
                          aria-label={FINISHES[k].name}
                          title={FINISHES[k].name}
                          onClick={() => p.setFurniture(p.furniture.map((x) => (x.uid === f.uid ? { ...x, finish: k } : x)))}
                        />
                      ))}
                    </span>
                    <button className="link tight" onClick={() => removeF(f.uid)} aria-label={`Remove the ${FURNITURE[f.type].name.toLowerCase()}`}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {p.furniture.length > 0 && <p className="note small">Drag furniture to move it, or select it and use the arrow keys.</p>}
          </div>
        )}

        <div className="card">
          <button className="btn primary wide" onClick={p.onDone} disabled={!!p.busy}>
            Next: add pieces
          </button>
        </div>
        <p className="sr-only" aria-live="polite">
          {status}
        </p>
      </aside>
    </main>
  );

  function rowProps() {
    return {
      drawingLook,
      busy: !!p.busy,
      onToggle: toggle,
      onHot: setHot,
      register: (id: number, el: HTMLButtonElement | null) => (el ? rows.current.set(id, el) : rows.current.delete(id)),
    };
  }
}

function ThingRow(props: {
  id: number;
  name: string;
  isOut: boolean;
  drawingLook: boolean;
  busy: boolean;
  onToggle: (id: number) => void;
  onHot: (id: number | null) => void;
  register: (id: number, el: HTMLButtonElement | null) => void;
}) {
  const { id, name, isOut, drawingLook } = props;
  const label = isOut ? (drawingLook ? 'Put back' : 'Taken out') : 'Take out';
  return (
    <li className={isOut ? 'out' : ''} onPointerEnter={() => props.onHot(id)} onPointerLeave={() => props.onHot(null)}>
      <span className="prep-name">{name}</span>
      <button
        ref={(el) => props.register(id, el)}
        className={`btn small${isOut ? '' : ' quiet'}`}
        disabled={(!drawingLook && isOut) || (!drawingLook && props.busy)}
        aria-label={`${label}: ${name}`}
        onFocus={() => props.onHot(id)}
        onBlur={() => props.onHot(null)}
        onClick={() => props.onToggle(id)}
      >
        {label}
      </button>
    </li>
  );
}
