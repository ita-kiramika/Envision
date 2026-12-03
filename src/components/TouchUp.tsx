import { useEffect, useRef, useState } from 'react';
import type { RoomPhoto } from '../lib/types';
import { removalAvailable, removeMarked } from '../lib/api';
import { enhanceInBrowser } from '../lib/enhance';

interface Props {
  room: RoomPhoto;
  canUndo: boolean;
  onChange: (r: RoomPhoto, label: string) => void;
  onUndo: () => void;
  editRequests: string;
  setEditRequests: (s: string) => void;
  onDone: () => void;
}

/**
 * Step 2: customers brush over things they'd like gone (their own vases, clutter, cables)
 * and can ask for an automatic brighten-and-clean-up. Anything trickier goes in the
 * free-text box and travels with a consult request.
 */
export function TouchUp({ room, canUndo, onChange, onUndo, editRequests, setEditRequests, onDone }: Props) {
  const view = useRef<HTMLCanvasElement>(null);
  const mask = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const painting = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [brush, setBrush] = useState(40);
  const [hasMarks, setHasMarks] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [enhanced, setEnhanced] = useState(false);
  const canRemove = removalAvailable();

  // brush size in image px, relative to the photo so it feels the same on any resolution
  const brushPx = (brush / 1000) * Math.max(room.width, room.height);

  useEffect(() => {
    const m = mask.current;
    m.width = room.width;
    m.height = room.height;
    setHasMarks(false);
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.src]);

  const redraw = () => {
    const c = view.current;
    if (!c) return;
    c.width = room.width;
    c.height = room.height;
    const ctx = c.getContext('2d')!;
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, room.width, room.height);
      ctx.globalAlpha = 0.5;
      ctx.drawImage(mask.current, 0, 0);
      ctx.globalAlpha = 1;
    };
    img.src = room.src;
  };

  const toImage = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * room.width, y: ((e.clientY - r.top) / r.height) * room.height };
  };
  const stroke = (p: { x: number; y: number }) => {
    const m = mask.current.getContext('2d')!;
    m.strokeStyle = m.fillStyle = '#7fae3a';
    m.lineWidth = brushPx;
    m.lineCap = m.lineJoin = 'round';
    m.beginPath();
    const a = last.current ?? p;
    m.moveTo(a.x, a.y);
    m.lineTo(p.x, p.y);
    m.stroke();
    last.current = p;
    setHasMarks(true);
    redraw();
  };

  const clearMarks = () => {
    mask.current.getContext('2d')!.clearRect(0, 0, room.width, room.height);
    setHasMarks(false);
    redraw();
  };

  const run = async (label: string, fn: () => Promise<RoomPhoto>) => {
    setErr(null);
    setBusy(label);
    try {
      onChange(await fn(), label);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  };

  const doRemove = () =>
    run('Removing', async () => {
      const blob: Blob = await new Promise((res) => mask.current.toBlob((b) => res(b!), 'image/png'));
      return removeMarked(room, blob);
    });

  return (
    <main className="wrap">
      <section className="stage">
        <canvas
          ref={view}
          className="touch-canvas"
          style={{ aspectRatio: `${room.width} / ${room.height}` }}
          onPointerDown={(e) => {
            if (busy || !canRemove) return;
            painting.current = true;
            last.current = null;
            (e.target as Element).setPointerCapture(e.pointerId);
            stroke(toImage(e));
          }}
          onPointerMove={(e) => painting.current && stroke(toImage(e))}
          onPointerUp={() => (painting.current = false)}
          onPointerCancel={() => (painting.current = false)}
          aria-label="Your photo. Brush over anything you'd like removed."
        />
        <div className="hint">{busy ? `${busy}… this takes a few seconds` : canRemove ? 'Brush over anything you want removed.' : 'Your photo'}</div>
      </section>

      <aside className="side">
        <div className="card">
          <h2>Step 2: Touch up your photo</h2>
          <p className="note">
            Optional.{' '}
            {canRemove ? "Clear a spot for new art by brushing over pieces you'd move, then tap Remove." : 'Brighten a dark photo, or tell us what you would like changed.'}
          </p>
          {canRemove && (
          <>
          <label className="field">
            <span>Brush size</span>
            <input type="range" min={10} max={120} value={brush} onChange={(e) => setBrush(+e.target.value)} />
          </label>
          <div className="row wrapgap">
            <button className="btn primary" disabled={!hasMarks || !!busy} onClick={doRemove}>
              Remove marked areas
            </button>
            <button className="btn" disabled={!hasMarks || !!busy} onClick={clearMarks}>
              Clear marks
            </button>
          </div>
          </>
          )}
          <div className="row wrapgap" style={{ marginTop: 8 }}>
            <button
              className="btn"
              disabled={!!busy || enhanced}
              onClick={() => run('Brightening', () => enhanceInBrowser(room)).then(() => setEnhanced(true))}
            >
              {enhanced ? 'Brightened' : 'Brighten and clean up'}
            </button>
            <button className="btn" disabled={!canUndo || !!busy} onClick={() => { onUndo(); setEnhanced(false); }}>
              Undo last change
            </button>
          </div>
          {err && <p className="error">{err}</p>}
          {canRemove && <p className="note small">Removing sends your photo securely to Kiramika's photo tool. It isn't shared or kept. Brightening happens on your device.</p>}

          <label className="field">
            <span>Anything else you'd like changed? (optional)</span>
            <textarea rows={3} value={editRequests} onChange={(e) => setEditRequests(e.target.value)} placeholder="For example: hide the cords, or show the shelf painted white" />
          </label>
          <p className="note small">Our team will look at this if you request a live consult.</p>

          <button className="btn primary" disabled={!!busy} onClick={onDone}>
            Next: show us the scale
          </button>
        </div>
      </aside>
    </main>
  );
}
