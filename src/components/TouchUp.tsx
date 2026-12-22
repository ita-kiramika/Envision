import { useEffect, useRef, useState } from 'react';
import type { RoomPhoto } from '../lib/types';
import { editAreas, removalAvailable } from '../lib/api';
import { enhanceInBrowser } from '../lib/enhance';
import { track } from '../lib/track';

interface Props {
  room: RoomPhoto;
  canUndo: boolean;
  onChange: (r: RoomPhoto, label: string) => void;
  onUndo: () => void;
  onDone: () => void;
  /** The main button's words: "Next: measure", or a way back when the room is already measured. */
  doneLabel?: string;
  /** Circled areas and their notes. Kept by the parent so they survive moving between steps. */
  areas: Area[];
  setAreas: React.Dispatch<React.SetStateAction<Area[]>>;
}

type Pt = { x: number; y: number };
type Shape = { kind: 'loop'; pts: Pt[] } | { kind: 'paint'; pts: Pt[]; w: number };
export interface Area {
  id: number;
  shapes: Shape[];
  note: string;
}

const COLORS = ['#C8862E', '#556B2F', '#7A5C99', '#2F6B6B', '#A8483B', '#3C2C19'];
const SUGGESTIONS = ['Remove it', 'Make it match the wall', 'Replace with a plant', 'Paint it white'];
const color = (i: number) => COLORS[i % COLORS.length];

function drawShapes(ctx: CanvasRenderingContext2D, shapes: Shape[], fill: string, lineW: number) {
  ctx.fillStyle = ctx.strokeStyle = fill;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const s of shapes) {
    ctx.beginPath();
    s.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    if (s.kind === 'loop') {
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = lineW * 2;
      ctx.stroke();
    } else {
      ctx.lineWidth = s.w;
      if (s.pts.length === 1) ctx.lineTo(s.pts[0].x + 0.1, s.pts[0].y);
      ctx.stroke();
    }
  }
}

function centerOf(shapes: Shape[]): Pt {
  const pts = shapes.flatMap((s) => s.pts);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/**
 * Step 2. Circle an area, say what should happen there, preview, then keep or try again.
 * "Remove it" is erased by the photo tool. Other notes ("paint the wall white") use an
 * image model on the photo tool when it's switched on; otherwise they go to our team.
 */
export function TouchUp({ room, canUndo, onChange, onUndo, onDone, doneLabel = 'Next: measure', areas, setAreas }: Props) {
  const view = useRef<HTMLCanvasElement>(null);
  const live = useRef<Shape | null>(null);
  const imgs = useRef(new Map<string, HTMLImageElement>());
  const nextId = useRef(Math.max(0, ...areas.map((a) => a.id)) + 1);
  const lastSrc = useRef(room.src);
  const [active, setActive] = useState<number | null>(null);
  const [tool, setTool] = useState<'loop' | 'paint'>('loop');
  const [brush, setBrush] = useState(40);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<RoomPhoto | null>(null);
  const [showBefore, setShowBefore] = useState(false);
  const canEdit = removalAvailable();

  const side = Math.max(room.width, room.height);
  const brushPx = (brush / 1000) * side;
  const lineW = Math.max(3, side / 400);

  // A kept edit or undo gives a new photo: start the circles fresh.
  useEffect(() => {
    if (lastSrc.current === room.src) return;
    lastSrc.current = room.src;
    setAreas([]);
    setActive(null);
    setPreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.src]);

  useEffect(() => {
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, active, preview, showBefore, room.src]);

  const withImage = (src: string, fn: (img: HTMLImageElement) => void) => {
    const hit = imgs.current.get(src);
    if (hit?.complete && hit.naturalWidth) return fn(hit);
    const img = hit ?? new Image();
    img.addEventListener('load', () => fn(img), { once: true });
    if (!hit) {
      img.src = src;
      imgs.current.set(src, img);
    }
  };

  const redraw = () => {
    const c = view.current;
    if (!c) return;
    const shown = preview && !showBefore ? preview : room;
    withImage(shown.src, (img) => {
      if (c.width !== room.width) c.width = room.width;
      if (c.height !== room.height) c.height = room.height;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, room.width, room.height);
      if (preview) return;
      areas.forEach((a, i) => {
        if (!a.shapes.length) return;
        ctx.globalAlpha = a.id === active ? 0.5 : 0.32;
        drawShapes(ctx, a.shapes, color(i), lineW);
        ctx.globalAlpha = 1;
        const p = centerOf(a.shapes);
        const r = lineW * 6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = color(i);
        ctx.fill();
        ctx.lineWidth = lineW;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = `600 ${r * 1.1}px Avenir, 'Nunito Sans', sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), p.x, p.y + r * 0.05);
      });
      const s = live.current;
      if (s && s.pts.length > 1) {
        ctx.beginPath();
        s.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.lineCap = ctx.lineJoin = 'round';
        if (s.kind === 'paint') {
          ctx.globalAlpha = 0.45;
          ctx.strokeStyle = color(areas.length);
          ctx.lineWidth = s.w;
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = lineW * 2;
          ctx.stroke();
          ctx.strokeStyle = color(areas.length);
          ctx.lineWidth = lineW;
          ctx.setLineDash([lineW * 3, lineW * 2]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    });
  };

  const toImage = (e: React.PointerEvent): Pt => {
    const r = view.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * room.width, y: ((e.clientY - r.top) / r.height) * room.height };
  };

  const finishShape = () => {
    const s = live.current;
    live.current = null;
    if (!s || (s.kind === 'loop' && s.pts.length < 3)) return redraw();
    // Painting adds to the area you're working on; a new loop is always a new area.
    const cur = areas.find((a) => a.id === active);
    if (s.kind === 'paint' && cur) {
      setAreas((l) => l.map((a) => (a.id === cur.id ? { ...a, shapes: [...a.shapes, s] } : a)));
    } else {
      const a: Area = { id: nextId.current++, shapes: [s], note: '' };
      setAreas((l) => [...l, a]);
      setActive(a.id);
    }
  };

  const setNote = (id: number, note: string) => setAreas((l) => l.map((a) => (a.id === id ? { ...a, note } : a)));
  const removeArea = (id: number) => {
    setAreas((l) => l.filter((a) => a.id !== id));
    if (active === id) setActive(null);
  };

  const maskFor = (a: Area): Promise<Blob> => {
    const c = document.createElement('canvas');
    c.width = room.width;
    c.height = room.height;
    drawShapes(c.getContext('2d')!, a.shapes, '#fff', lineW);
    return new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
  };

  const makePreview = async () => {
    setErr(null);
    setBusy(areas.some((a) => a.note.trim() && !/^remove/i.test(a.note.trim())) ? 'Making your changes' : 'Removing');
    try {
      const masks = await Promise.all(areas.map(maskFor));
      const notes = areas.map((a) => a.note.trim() || 'Remove it');
      setPreview(await editAreas(room, masks, notes));
      track('tidy_preview', null, { areas: notes.length, written: notes.filter((n) => !/^remove/i.test(n)).length });
      setShowBefore(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  };

  const keep = () => {
    if (!preview) return;
    const p = preview;
    setPreview(null);
    onChange(p, 'Edited');
    track('tidy_kept');
  };
  const discard = () => {
    if (preview) URL.revokeObjectURL(preview.src);
    setPreview(null);
  };

  const brighten = async () => {
    setErr(null);
    setBusy('Brightening');
    try {
      onChange(await enhanceInBrowser(room), 'Brightened');
    } catch {
      setErr('Something went wrong.');
    } finally {
      setBusy(null);
    }
  };

  const drawing = !preview && !busy;
  const cur = areas.find((a) => a.id === active);
  const curIdx = areas.findIndex((a) => a.id === active);
  const editing = !!busy && busy !== 'Brightening';
  const hint = busy
    ? null
    : preview
      ? showBefore
        ? 'Before'
        : 'Preview. Nothing is saved until you tap Keep.'
      : tool === 'loop'
        ? 'Draw a loop around the thing you want changed.'
        : cur
          ? `Painting adds to area ${curIdx + 1}.`
          : 'Paint over the thing you want changed.';

  return (
    <main className="wrap">
      <section className="stage">
        <canvas
          ref={view}
          className={`touch-canvas${drawing ? '' : ' idle'}`}
          style={{ aspectRatio: `${room.width} / ${room.height}` }}
          onPointerDown={(e) => {
            if (!drawing) return;
            (e.target as Element).setPointerCapture(e.pointerId);
            const p = toImage(e);
            live.current = tool === 'loop' ? { kind: 'loop', pts: [p] } : { kind: 'paint', pts: [p], w: brushPx };
            redraw();
          }}
          onPointerMove={(e) => {
            if (!live.current) return;
            live.current.pts.push(toImage(e));
            redraw();
          }}
          onPointerUp={finishShape}
          onPointerCancel={() => {
            live.current = null;
            redraw();
          }}
          aria-label="Your photo. Circle anything you'd like changed."
        />
        {hint && <div className="hint">{hint}</div>}
      </section>

      <aside className="side">
        <div className="card">
          <h2>Clean up your photo</h2>

          {preview ? (
            <div className="preview-box">
              <b>How does this look?</b>
              <div className="seg2" role="group" aria-label="Compare">
                <button aria-pressed={!showBefore} onClick={() => setShowBefore(false)}>
                  After
                </button>
                <button aria-pressed={showBefore} onClick={() => setShowBefore(true)}>
                  Before
                </button>
              </div>
              <div className="row wrapgap">
                <button className="btn primary" onClick={keep}>
                  Keep this
                </button>
                <button className="btn" onClick={discard}>
                  Try again
                </button>
              </div>
              <p className="note small">Try again keeps your circles and notes so you can adjust them.</p>
            </div>
          ) : (
            <>
              <p className="note">Optional. Circle something in your photo, then tell us what to do with it. You can circle a few things.</p>
              <div className="seg2" role="group" aria-label="How to mark">
                <button aria-pressed={tool === 'loop'} onClick={() => setTool('loop')}>
                  Circle it
                </button>
                <button aria-pressed={tool === 'paint'} onClick={() => setTool('paint')}>
                  Paint over it
                </button>
              </div>
              {tool === 'paint' && (
                <label className="field">
                  <span>Brush size</span>
                  <input type="range" min={10} max={120} value={brush} onChange={(e) => setBrush(+e.target.value)} />
                </label>
              )}

              {areas.length > 0 && (
                <ul className="areas">
                  {areas.map((a, i) => (
                    <li key={a.id} className={a.id === active ? 'on' : ''} style={{ ['--c' as string]: color(i) }}>
                      <div className="row between">
                        <button className="area-name" onClick={() => setActive(a.id === active ? null : a.id)}>
                          <span className="dot">{i + 1}</span>
                          {a.note.trim() || 'Remove it'}
                        </button>
                        <button className="link" onClick={() => removeArea(a.id)} aria-label={`Delete area ${i + 1}`}>
                          Delete
                        </button>
                      </div>
                      {a.id === active && (
                        <div className="area-edit">
                          <div className="chips">
                            {SUGGESTIONS.map((s) => (
                              <button key={s} className="chip" aria-pressed={(a.note.trim() || 'Remove it') === s} onClick={() => setNote(a.id, s)}>
                                {s}
                              </button>
                            ))}
                          </div>
                          <label className="field">
                            <span>Or describe the change for area {i + 1}</span>
                            <textarea
                              rows={2}
                              value={a.note === 'Remove it' ? '' : a.note}
                              placeholder="e.g. replace the frame with a mirror"
                              onChange={(e) => setNote(a.id, e.target.value)}
                            />
                          </label>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {canEdit ? (
                <div className="row wrapgap">
                  <button
                    className={`btn primary${editing ? ' working' : ''}`}
                    disabled={!areas.length || !!busy}
                    aria-busy={editing}
                    onClick={makePreview}
                  >
                    <span className="working-label">{editing ? `${busy}…` : 'Preview changes'}</span>
                  </button>
                  {editing && <p className="note small working-note" role="status">This can take up to a minute.</p>}
                </div>
              ) : (
                areas.length > 0 && (
                  <p className="note small">
                    Automatic changes are being switched on. For now, your notes go to our team when you request a live consult.
                  </p>
                )
              )}
              {canEdit && areas.length > 0 && <p className="note small">Your photo goes to Kiramika's photo tool only to make the preview. It isn't kept.</p>}
            </>
          )}
          {err && <p className="error">{err}</p>}

          <div className="row wrapgap divider">
            <button className={`btn${busy === 'Brightening' ? ' working' : ''}`} disabled={!!busy || !!preview} aria-busy={busy === 'Brightening'} onClick={brighten}>
              <span className="working-label">{busy === 'Brightening' ? 'Brightening…' : 'Brighten photo'}</span>
            </button>
            <button className="btn" disabled={!canUndo || !!busy || !!preview} onClick={onUndo}>
              Undo last change
            </button>
          </div>

          <button className="btn primary wide" disabled={!!busy || !!preview} onClick={onDone}>
            {doneLabel}
          </button>
        </div>
      </aside>
    </main>
  );
}
