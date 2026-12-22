import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { realSize, type RealSize } from '../lib/scale';
import { frameTier } from '../lib/floatFrame';
import { cleanInset, innerAspect } from '../lib/api';
import { FixPicture, type FixRow } from './FixPicture';

type Kind = 'object' | 'wall';
type Frame = 'float' | 'frame';

interface Row extends FixRow {
  artist: string;
  kind: Kind;
  kind_status: string;
  product_url: string;
  cutout_review: 'good' | 'bad' | null;
  cutout_aspect: number | null;
  cutout_inset: number[] | null;
  active: boolean;
  height_in: number | null;
  width_in: number | null;
  depth_in: number | null;
  dims_text: string | null;
  dims_status: string;
  float_frame: boolean;
  frame_kind: Frame | null;
}

const COLS =
  'id,name,artist,kind,kind_status,product_url,image_url,gallery,cutout_photo,cutout_boxes,cutout_url,cutout_prev_url,cutout_status,cutout_review,cutout_aspect,cutout_inset,active,height_in,width_in,depth_in,dims_text,dims_status,float_frame,frame_kind';

const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
const q4 = (n: number) => Math.round(n * 4) / 4;
/** Cutouts bundled with the site are stored as "products/x.webp"; admin lives one folder down. */
const src = (u: string) => (/^(https?:)?\//.test(u) ? u : `../${u}`);
const wixThumb = (u: string) => (/wixstatic\.com/.test(u) && !u.includes('/v1/') ? `${u}/v1/fit/w_176,h_176,q_80/file.jpg` : u);
const asciiKey = (id: string) => id.normalize('NFKD').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80) || 'piece';
const frameOf = (r: Row): Frame | null => r.frame_kind ?? (r.float_frame ? 'float' : null);

function sizeShown(r: Row): RealSize | null {
  const a = innerAspect(num(r.cutout_aspect) ?? undefined, cleanInset(r.cutout_inset));
  if (!a || r.height_in == null) return null;
  return realSize(
    { kind: r.kind, heightIn: Number(r.height_in), widthIn: num(r.width_in) ?? undefined, depthIn: num(r.depth_in) ?? undefined, sizeSure: r.dims_status === 'confirmed' || r.dims_status === 'labeled' },
    a,
  );
}

/** What about a piece needs a look, in plain words. Empty when it's all set. */
export function todo(r: Row): string[] {
  const out: string[] = [];
  if (r.kind_status === 'guess') out.push('Pick whether it hangs or stands');
  if (r.cutout_status === 'failed' || (!r.cutout_url && r.kind_status !== 'guess')) out.push('No picture yet');
  else if (r.cutout_status === 'pending') out.push('Picture is being made');
  else if (r.cutout_review === 'bad') out.push('Picture marked Needs work');
  else if (r.cutout_url && !r.cutout_review) out.push('Picture not checked yet');
  if (r.height_in == null) out.push('No size yet');
  else if (r.dims_status !== 'confirmed') {
    const s = sizeShown(r);
    if (s && ((s.rule === 'turned' && s.mismatch > 1.15) || (s.rule === 'capped' && s.mismatch > 1.15) || s.mismatch > 1.35)) out.push("Size doesn't match the picture's shape");
  }
  return out;
}

/** The part of a picture that isn't see-through, so empty margins around a cutout don't count toward its size. */
function opaqueBox(bmp: ImageBitmap): { x: number; y: number; w: number; h: number } {
  const all = { x: 0, y: 0, w: bmp.width, h: bmp.height };
  const k = Math.min(1, 600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return all;
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (d[(y * c.width + x) * 4 + 3] > 24) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return all;
  const x = Math.max(0, Math.floor(x0 / k)), y = Math.max(0, Math.floor(y0 / k));
  return { x, y, w: Math.min(bmp.width - x, Math.ceil((x1 + 1) / k) - x), h: Math.min(bmp.height - y, Math.ceil((y1 + 1) / k) - y) };
}

/** Any photo, any size: scaled to at most 2000 px and saved as WEBP (transparency kept), plus a 240 px thumbnail. */
async function prepPicture(f: File): Promise<{ full: Blob; thumb: Blob; aspect: number }> {
  const bmp = await createImageBitmap(f);
  const box = opaqueBox(bmp);
  const enc = async (max: number, q: number) => {
    const k = Math.min(1, max / Math.max(box.w, box.h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(box.w * k));
    c.height = Math.max(1, Math.round(box.h * k));
    const g = c.getContext('2d');
    if (!g) throw new Error('no canvas');
    g.drawImage(bmp, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', q));
    if (!b) throw new Error('no blob');
    return b;
  };
  let full = await enc(2000, 0.9);
  if (full.size > 4.5 * 1024 * 1024) full = await enc(1600, 0.82);
  if (full.size > 4.9 * 1024 * 1024) full = await enc(1200, 0.75);
  const thumb = await enc(240, 0.85);
  const aspect = box.w / box.h;
  bmp.close();
  return { full, thumb, aspect };
}

export function ProductRow({ r, db, onChange, onMsg }: { r: Row; db: SupabaseClient; onChange: (patch: Partial<Row> | null) => void; onMsg: (m: string) => void }) {
  const [editSize, setEditSize] = useState(false);
  const [h, setH] = useState(String(r.height_in ?? ''));
  const [w, setW] = useState(String(r.width_in ?? ''));
  const [d, setD] = useState(String(r.depth_in ?? ''));
  const [fixing, setFixing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const shown = sizeShown(r);
  const issues = todo(r);
  const fitsFloat = !!frameTier(Number(r.width_in ?? 0), Number(r.height_in ?? 0));

  const update = async (patch: Partial<Row>, okMsg: string) => {
    onChange(patch);
    const { error } = await db.from('products').update(patch).eq('id', r.id);
    if (error) {
      onMsg(`Couldn't save ${r.name}: ${error.message}`);
      onChange(null);
    } else onMsg(okMsg);
  };

  const setType = async (kind: Kind) => {
    setBusy(true);
    const { error } = await db.rpc('admin_set_kind', { p_id: r.id, p_kind: kind });
    setBusy(false);
    if (error) return onMsg(`Couldn't save ${r.name}: ${error.message}`);
    const remade = r.cutout_status !== 'manual' && (kind !== r.kind || !r.cutout_url);
    onMsg(`${r.name}: ${kind === 'wall' ? 'hangs on a wall' : 'stands on a surface'}.${remade ? ' Its picture is being made and shows in about a minute.' : ''}`);
    onChange(null);
  };

  const saveSize = (vals: { h: number; w: number | null; d: number | null }) => {
    if (!(vals.h > 0 && vals.h < 400)) return onMsg('Please enter the height in inches.');
    setEditSize(false);
    return update({ height_in: vals.h, width_in: vals.w, depth_in: vals.d, dims_status: 'confirmed' }, `${r.name}: size saved. The store sync won't change it.`);
  };

  // "Looks right" saves the size the planner shows now, so a turned piece stays turned.
  const confirmShown = () => {
    if (!shown) return;
    const nums = [num(r.height_in), num(r.width_in), num(r.depth_in)].filter((n): n is number => !!n && n > 0);
    const used = [q4(shown.h), q4(shown.w)];
    const rest = nums.find((n) => !used.includes(q4(n)));
    return saveSize({ h: q4(shown.h), w: q4(shown.w), d: rest ?? null });
  };

  const review = (v: 'good' | 'bad') => {
    const next = r.cutout_review === v ? null : v;
    return update({ cutout_review: next, cutout_reviewed_at: next ? new Date().toISOString() : null } as Partial<Row>, `${r.name}: picture ${next === 'good' ? 'marked Good' : next === 'bad' ? 'marked Needs work' : 'mark cleared'}.`);
  };

  const upload = async (f: File) => {
    const say = (m: string) => {
      setNote(m);
      onMsg(m);
    };
    setBusy(true);
    setNote('Getting the picture ready…');
    let img: { full: Blob; thumb: Blob; aspect: number };
    try {
      img = await prepPicture(f);
    } catch {
      setBusy(false);
      return say(`Couldn't read ${f.name || 'that file'}. Please use a PNG, WEBP or JPG.`);
    }
    const base = `manual/${asciiKey(r.id)}-${Date.now()}`;
    const ext = (b: Blob) => (b.type === 'image/png' ? 'png' : 'webp'); // older Safari can't write WEBP and gives PNG
    const bucket = db.storage.from('product-cutouts');
    const up = await bucket.upload(`${base}.${ext(img.full)}`, img.full, { contentType: img.full.type || 'image/webp' });
    if (up.error) {
      setBusy(false);
      return say(`Upload failed: ${up.error.message}`);
    }
    const th = await bucket.upload(`${base}-thumb.${ext(img.thumb)}`, img.thumb, { contentType: img.thumb.type || 'image/webp' });
    const url = bucket.getPublicUrl(`${base}.${ext(img.full)}`).data.publicUrl;
    const thumb = th.error ? null : bucket.getPublicUrl(`${base}-thumb.${ext(img.thumb)}`).data.publicUrl;
    const { error } = await db
      .from('products')
      .update({ cutout_url: url, cutout_prev_url: r.cutout_url, thumb_url: thumb, cutout_status: 'manual', cutout_aspect: img.aspect, cutout_inset: null })
      .eq('id', r.id);
    setBusy(false);
    if (error) return say(`Saved the file but couldn't update ${r.name}: ${error.message}`);
    say(`${r.name}: new picture is live. Mark it Good once you've looked.`);
    onChange(null);
  };

  const pic = r.cutout_url ? src(r.cutout_url) : r.image_url ? wixThumb(r.image_url) : null;

  return (
    <li className={r.active ? '' : 'is-hidden'}>
      <div className="thumb">{pic ? <img src={pic} alt="" loading="lazy" /> : <span>No image</span>}</div>
      <div className="prod-main">
        <b>{r.name}</b>
        <small>
          {r.artist} · <a href={r.product_url} target="_blank" rel="noopener">listing</a>
          {!r.active && <> · <span className="st-hidden">Hidden from the planner</span></>}
        </small>
        <small>
          {shown ? (
            <>
              Shows <b>{q4(shown.w)}" wide x {q4(shown.h)}" high</b>
              {r.dims_status === 'confirmed' ? ' (confirmed)' : ''}
            </>
          ) : r.height_in == null ? (
            'No size yet, so customers can’t place it'
          ) : (
            `${Number(r.height_in)}" high`
          )}
          {' · '}listing says {r.dims_text || 'nothing'}
        </small>
        {issues.length > 0 && <small className="st-failed">{issues.join(' · ')}</small>}

        <div className="prod-controls">
          <label className="ctl">
            <span>Type</span>
            <select value={r.kind_status === 'guess' ? '' : r.kind} disabled={busy} onChange={(e) => e.target.value && setType(e.target.value as Kind)}>
              {r.kind_status === 'guess' && <option value="">Pick one</option>}
              <option value="wall">Hangs on a wall</option>
              <option value="object">Stands on a surface</option>
            </select>
          </label>

          {r.kind === 'wall' && r.kind_status !== 'guess' && (
            <label className="ctl">
              <span>Frame</span>
              <select
                value={frameOf(r) ?? ''}
                onChange={(e) => {
                  const k = (e.target.value || null) as Frame | null;
                  update({ frame_kind: k, float_frame: k === 'float' }, `${r.name}: ${k === 'float' ? 'Thames floating frame offered' : k === 'frame' ? 'frame and mat offered' : 'no frame offered'}.`);
                }}
              >
                <option value="">No frame</option>
                <option value="float" disabled={!fitsFloat && frameOf(r) !== 'float'}>
                  Floating frame (Thames){fitsFloat ? '' : ', too big'}
                </option>
                <option value="frame">Frame and mat</option>
              </select>
            </label>
          )}

          <span className="ctl">
            <span>Size</span>
            <span className="row wrapgap">
              {shown && r.dims_status !== 'confirmed' && (
                <button className="btn small" onClick={confirmShown}>
                  Looks right
                </button>
              )}
              <button
                className="btn small"
                aria-expanded={editSize}
                onClick={() => {
                  setH(String(r.height_in ?? ''));
                  setW(String(r.width_in ?? ''));
                  setD(String(r.depth_in ?? ''));
                  setEditSize(!editSize);
                }}
              >
                {editSize ? 'Close' : 'Change'}
              </button>
            </span>
          </span>

          <span className="ctl">
            <span>Picture</span>
            <span className="row wrapgap">
              {r.cutout_url && (
                <span className="review-pick" role="group" aria-label={`Picture of ${r.name}`}>
                  <button className="good" aria-pressed={r.cutout_review === 'good'} onClick={() => review('good')}>
                    Good
                  </button>
                  <button className="bad" aria-pressed={r.cutout_review === 'bad'} onClick={() => review('bad')}>
                    Needs work
                  </button>
                </span>
              )}
              <label className={`btn small${busy ? ' disabled' : ''}`}>
                {busy ? 'Working…' : 'Upload'}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) upload(f);
                  }}
                />
              </label>
              <button className="btn small" aria-expanded={fixing} onClick={() => setFixing(!fixing)}>
                {fixing ? 'Close' : 'Fix'}
              </button>
            </span>
          </span>

          <span className="ctl">
            <span>Planner</span>
            <button
              className={`btn small${r.active ? '' : ' primary'}`}
              onClick={() => update({ active: !r.active }, r.active ? `${r.name} is hidden from the planner. Find it under Hidden to show it again.` : `${r.name} is back in the planner.`)}
            >
              {r.active ? 'Hide' : 'Show'}
            </button>
          </span>
        </div>

        {note && <p className="note ok row-note" role="status">{note}</p>}
        {editSize && (
          <div className="size-edit">
            <label>
              Height <input inputMode="decimal" value={h} onChange={(e) => setH(e.target.value)} />
            </label>
            <label>
              Width <input inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} />
            </label>
            <label>
              Depth <input inputMode="decimal" value={d} onChange={(e) => setD(e.target.value)} />
            </label>
            <button className="btn small primary" onClick={() => saveSize({ h: Number(h), w: num(w), d: num(d) })}>
              Save size
            </button>
            <small>Inches. Height is top to bottom as the piece stands or hangs. Saved sizes are never changed by the store sync.</small>
          </div>
        )}
        {fixing && (
          <FixPicture
            db={db}
            row={r}
            onDone={(m) => {
              setFixing(false);
              onMsg(m);
              onChange(null);
            }}
          />
        )}
      </div>
    </li>
  );
}

/** Products: every piece in one list, with its type, size, frame, picture and whether it shows in the planner. */
export function Products({ db, onCount }: { db: SupabaseClient; onCount?: (n: number) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [show, setShow] = useState<'look' | 'all' | 'hidden'>('look');
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');

  const load = () =>
    db
      .from('products')
      .select(COLS)
      .eq('available', true)
      .order('artist')
      .order('name')
      .then(({ data, error }) => {
        if (error) return setMsg(error.message);
        const r = (data as unknown as Row[]) ?? [];
        setRows(r);
        onCount?.(r.filter((x) => x.active && todo(x).length).length);
      });
  useEffect(() => {
    load();
  }, []);

  const lists = useMemo(() => {
    const all = rows ?? [];
    const live = all.filter((r) => r.active);
    return { all: live, look: live.filter((r) => todo(r).length), hidden: all.filter((r) => !r.active) };
  }, [rows]);

  if (!rows) return msg ? <p className="error">{msg}</p> : <p className="note">Loading…</p>;
  const needle = q.trim().toLowerCase();
  const shown = lists[show].filter((r) => !needle || `${r.name} ${r.artist}`.toLowerCase().includes(needle));

  // Change one row in place; null reloads the list from the database.
  const change = (id: string) => (patch: Partial<Row> | null) => (patch ? setRows((l) => l && l.map((x) => (x.id === id ? { ...x, ...patch } : x))) : load());

  return (
    <section className="card">
      <h2>Products</h2>
      <p className="note">
        Every piece for sale in your store, with everything Envision needs for it in one row: whether it hangs or stands, its size, a frame for wall
        pieces, its picture, and whether customers see it in the planner. Click a picture to see it large. Changes save right away.
      </p>
      <div className="row wrapgap toolbar">
        <div className="seg3" role="group" aria-label="Show">
          <button aria-pressed={show === 'look'} onClick={() => setShow('look')}>Needs a look ({lists.look.length})</button>
          <button aria-pressed={show === 'all'} onClick={() => setShow('all')}>All ({lists.all.length})</button>
          <button aria-pressed={show === 'hidden'} onClick={() => setShow('hidden')}>Hidden ({lists.hidden.length})</button>
        </div>
        <input className="search" type="search" placeholder="Search pieces or artists" aria-label="Search pieces or artists" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {msg && <p className="note ok" role="status">{msg}</p>}
      {shown.length === 0 ? (
        <p className="note">
          {show === 'look' ? 'Nothing needs a look. Every piece is set.' : show === 'hidden' ? 'No pieces are hidden. Use Hide on any piece to take it out of the planner until it’s ready.' : 'No pieces found.'}
        </p>
      ) : (
        <ul className="piece-rows products">
          {shown.map((r) => (
            <ProductRow key={r.id} r={r} db={db} onChange={change(r.id)} onMsg={setMsg} />
          ))}
        </ul>
      )}
    </section>
  );
}
