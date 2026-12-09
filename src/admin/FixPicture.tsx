import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Box = [number, number, number, number];

export interface FixRow {
  id: string;
  name: string;
  image_url: string | null;
  gallery: string[] | null;
  cutout_photo: string | null;
  cutout_boxes: Box[] | null;
  cutout_url: string | null;
  cutout_prev_url?: string | null;
  cutout_status: string;
  kind?: string;
}

const preview = (u: string, w = 900) => (/static\.wixstatic\.com\/media\//.test(u) && !u.includes('/v1/') ? `${u}/v1/fit/w_${w},h_${w},q_85/file.jpg` : u);
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Fix a cutout: choose which product photo to use, draw a box around each piece in it
 * (a set gets one box per piece), and make the cutout again. Boxes are kept as fractions
 * of the photo so they work at any size.
 */
export function FixPicture({ db, row, onDone }: { db: SupabaseClient; row: FixRow; onDone: (msg: string) => void }) {
  const photos = Array.from(new Set([...(row.gallery ?? []), ...(row.image_url ? [row.image_url] : [])]));
  const [photo, setPhoto] = useState(row.cutout_photo ?? row.image_url ?? photos[0] ?? '');
  const [boxes, setBoxes] = useState<Box[]>(row.cutout_photo === photo || (!row.cutout_photo && photo === row.image_url) ? row.cutout_boxes ?? [] : []);
  const [draft, setDraft] = useState<Box | null>(null);
  const [state, setState] = useState<'idle' | 'working' | 'error'>('idle');
  const [err, setErr] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const start = useRef<[number, number] | null>(null);
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);

  const at = (e: React.PointerEvent): [number, number] => {
    const r = frame.current!.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  };
  const down = (e: React.PointerEvent) => {
    if (state === 'working') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = at(e);
    setDraft([...start.current, ...start.current] as Box);
  };
  const move = (e: React.PointerEvent) => {
    if (!start.current) return;
    const [x, y] = at(e);
    const [sx, sy] = start.current;
    setDraft([Math.min(sx, x), Math.min(sy, y), Math.max(sx, x), Math.max(sy, y)]);
  };
  const up = () => {
    if (draft && draft[2] - draft[0] > 0.03 && draft[3] - draft[1] > 0.03) setBoxes((b) => (row.kind === 'wall' ? [draft] : [...b, draft].slice(0, 12)));
    start.current = null;
    setDraft(null);
  };

  const pick = (u: string) => {
    setPhoto(u);
    setBoxes([]);
  };

  const make = async () => {
    setErr('');
    setResult(null);
    setState('working');
    const round = (b: Box) => b.map((n) => Math.round(n * 1000) / 1000) as Box;
    const { error } = await db.rpc('admin_remake_cutout', {
      p_id: row.id,
      p_photo: photo === row.image_url ? '' : photo,
      p_boxes: boxes.length ? boxes.map(round) : null,
    });
    if (error) {
      setState('error');
      return setErr(`Couldn't start it: ${error.message}`);
    }
    // The photo tool takes up to a minute, longer if it was asleep.
    for (let i = 0; i < 60 && alive.current; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      const { data } = await db.from('products').select('cutout_status,cutout_url').eq('id', row.id).single();
      if (data?.cutout_status === 'ready') {
        setState('idle');
        setResult(data.cutout_url);
        return;
      }
      if (data?.cutout_status === 'failed') {
        setState('error');
        return setErr('The photo tool could not find the piece. Try a tighter box, another photo, or upload your own image.');
      }
    }
    if (alive.current) {
      setState('error');
      setErr('This is taking longer than usual. It will keep going in the background; check back in a few minutes.');
    }
  };

  const undo = async () => {
    setErr('');
    const { error } = await db.rpc('admin_undo_cutout', { p_id: row.id });
    if (error) return setErr(`Couldn't go back: ${error.message}`);
    onDone(`${row.name} is back to its earlier cutout.`);
  };

  const shown = draft ? [...boxes, draft] : boxes;
  return (
    <div className="fixpic">
      {photos.length > 1 && (
        <div className="fixpic-photos" role="group" aria-label="Choose a photo">
          {photos.map((u) => (
            <button key={u} aria-pressed={u === photo} onClick={() => pick(u)} disabled={state === 'working'}>
              <img src={preview(u, 160)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      <p className="note">
        {row.kind === 'wall'
          ? 'Drag a box exactly along the edges of the piece (or its frame). The picture is cut to that box.'
          : 'Drag a box around the piece. For a set, draw one box around each piece. With no box, the tool picks the main object by itself.'}
      </p>
      <div className="fixpic-work">
        <div
          className="fixpic-frame"
          ref={frame}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          {photo ? <img src={preview(photo)} alt={`Photo of ${row.name}`} draggable={false} /> : <span className="note">No photo for this piece.</span>}
          {shown.map((b, i) => (
            <div
              key={i}
              className={`fixpic-box${b === draft ? ' draft' : ''}`}
              style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` }}
            >
              {b !== draft && <span>{i + 1}</span>}
            </div>
          ))}
        </div>
        {(result || row.cutout_url) && (
          <div className="fixpic-result">
            <small>{result ? 'New cutout' : 'Current cutout'}</small>
            <img src={/^(https?:)?\//.test((result ?? row.cutout_url)!) ? `${result ?? row.cutout_url}${result ? `?t=${Date.now()}` : ''}` : `../${row.cutout_url}`} alt="" />
          </div>
        )}
      </div>
      <div className="row wrapgap">
        <button className="btn small primary" onClick={make} disabled={!photo || state === 'working'}>
          {state === 'working' ? 'Making it… up to a minute' : 'Make new cutout'}
        </button>
        {boxes.length > 0 && state !== 'working' && (
          <button className="link" onClick={() => setBoxes([])}>
            Clear {boxes.length === 1 ? 'box' : `${boxes.length} boxes`}
          </button>
        )}
        {(result || row.cutout_prev_url) && state !== 'working' && (
          <button className="link" onClick={undo}>
            Go back to the earlier cutout
          </button>
        )}
        {result && (
          <button className="link" onClick={() => onDone(`${row.name} has a new cutout. It's live in the planner now.`)}>
            Done
          </button>
        )}
      </div>
      {err && <p className="error">{err}</p>}
    </div>
  );
}
