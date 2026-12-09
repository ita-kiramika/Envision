import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { realSize, type RealSize } from '../lib/scale';

interface Row {
  id: string;
  name: string;
  artist: string;
  kind: 'object' | 'wall';
  height_in: number | null;
  width_in: number | null;
  depth_in: number | null;
  dims_text: string | null;
  dims_status: string;
  cutout_url: string | null;
  cutout_aspect: number | null;
  product_url: string;
}

/** Cutouts bundled with the site are stored as "products/x.webp"; admin lives one folder down. */
const src = (u: string) => (/^(https?:)?\//.test(u) ? u : `../${u}`);

const q = (n: number) => Math.round(n * 4) / 4;
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));

/** Why a piece needs a look, in plain words, or null when it looks fine. */
function problem(r: Row, s: RealSize | null): string | null {
  if (r.height_in == null) return 'No size found in the listing, so it is hidden in the planner';
  if (!r.cutout_url) return null; // Piece images tab handles these
  if (!s) return null; // still loading
  if (r.dims_status === 'confirmed') return null;
  // A turn or shrink that leaves the picture matching the listing closely is almost always right,
  // so only the loose ones need a person.
  if (s.rule === 'turned' && s.mismatch > 1.15) return 'The picture fits the listed numbers the other way round, so we turned it';
  if (s.rule === 'capped' && s.mismatch > 1.15) return 'The picture is wider than the listed size allows, so we shrank it to fit';
  if (s.mismatch > 1.35) return 'The picture\'s shape does not match the listed size';
  return null;
}

function SizeRowView({ r, onSaved, db }: { r: Row; onSaved: () => void; db: SupabaseClient }) {
  const [aspect, setAspect] = useState<number | null>(num(r.cutout_aspect));
  const [edit, setEdit] = useState(false);
  const [h, setH] = useState(String(r.height_in ?? ''));
  const [w, setW] = useState(String(r.width_in ?? ''));
  const [d, setD] = useState(String(r.depth_in ?? ''));
  const [kind, setKind] = useState(r.kind);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const piece = { kind: r.kind, heightIn: num(r.height_in) ?? 0, widthIn: num(r.width_in) ?? undefined, depthIn: num(r.depth_in) ?? undefined, sizeSure: r.dims_status === 'confirmed' || r.dims_status === 'labeled' };
  const shown = aspect && r.height_in != null ? realSize(piece, aspect) : null;
  const why = problem(r, shown);

  const save = async (vals: { h: number; w: number | null; d: number | null; kind: 'object' | 'wall' }) => {
    setErr('');
    if (!(vals.h > 0 && vals.h < 400)) return setErr('Please enter the height in inches.');
    setBusy(true);
    const { error } = await db
      .from('products')
      .update({ height_in: vals.h, width_in: vals.w, depth_in: vals.d, dims_status: 'confirmed', kind: vals.kind, kind_status: 'confirmed' })
      .eq('id', r.id);
    setBusy(false);
    if (error) return setErr(`Could not save: ${error.message}`);
    setEdit(false);
    onSaved();
  };

  // "Looks right" saves the size as the planner shows it now, so turning a piece sticks.
  const confirmShown = () => {
    if (!shown) return;
    const nums = [num(r.height_in), num(r.width_in), num(r.depth_in)].filter((n): n is number => !!n && n > 0);
    const used = [q(shown.h), q(shown.w)];
    const rest = nums.find((n) => !used.includes(q(n)));
    return save({ h: q(shown.h), w: q(shown.w), d: rest ?? null, kind: r.kind });
  };

  return (
    <li>
      <div className="thumb">
        {r.cutout_url ? <img src={src(r.cutout_url)} alt="" loading="lazy" onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} /> : <span>No image</span>}
      </div>
      <div>
        <b>{r.name}</b>
        <small>
          {r.artist} · {r.kind === 'wall' ? 'Wall' : 'Tabletop'} · <a href={r.product_url} target="_blank" rel="noopener">listing</a>
        </small>
        <small>Listing says: {r.dims_text || 'nothing'}</small>
        <small>
          {shown ? (
            <>
              Planner shows it <b>{q(shown.w)}" wide x {q(shown.h)}" high</b>
              {r.dims_status === 'confirmed' ? ' · confirmed by you' : ''}
            </>
          ) : r.height_in == null ? null : (
            'Measuring the picture…'
          )}
        </small>
        {why && <small className="st-failed">{why}</small>}
        {edit && (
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
            <label>
              Type{' '}
              <select value={kind} onChange={(e) => setKind(e.target.value as 'object' | 'wall')}>
                <option value="object">Tabletop</option>
                <option value="wall">Wall</option>
              </select>
            </label>
            <small>Inches. Height is top to bottom as the piece stands or hangs.</small>
          </div>
        )}
        {err && <small className="st-failed">{err}</small>}
      </div>
      <div className="row wrapgap">
        {edit ? (
          <>
            <button className="btn small primary" disabled={busy} onClick={() => save({ h: Number(h), w: num(w), d: num(d), kind })}>
              {busy ? 'Saving…' : 'Save size'}
            </button>
            <button className="link" onClick={() => setEdit(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {shown && r.dims_status !== 'confirmed' && (
              <button className="btn small" disabled={busy} onClick={confirmShown}>
                Looks right
              </button>
            )}
            <button className="link" onClick={() => setEdit(true)}>
              Change size
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Piece sizes: shows how big each piece appears in the planner and flags the ones to check. */
export function SizeReview({ db }: { db: SupabaseClient }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [show, setShow] = useState<'check' | 'all'>('check');
  const [search, setSearch] = useState('');
  const [flags, setFlags] = useState<Record<string, boolean>>({});

  const load = () =>
    db
      .from('products')
      .select('id,name,artist,kind,height_in,width_in,depth_in,dims_text,dims_status,cutout_url,cutout_aspect,product_url')
      .eq('available', true)
      .eq('active', true)
      .order('artist')
      .order('name')
      .then(({ data }) => setRows((data as Row[]) ?? []));
  useEffect(() => {
    load();
  }, []);

  // Flags need each picture's shape. The sync stores it; measure the few it hasn't yet.
  useEffect(() => {
    if (!rows) return;
    let live = true;
    const out: Record<string, boolean> = {};
    const flag = (r: Row, aspect: number) => {
      const s = realSize(
        { kind: r.kind, heightIn: Number(r.height_in), widthIn: num(r.width_in) ?? undefined, depthIn: num(r.depth_in) ?? undefined, sizeSure: r.dims_status === 'confirmed' || r.dims_status === 'labeled' },
        aspect,
      );
      out[r.id] = !!problem(r, s);
    };
    Promise.all(
      rows.map(
        (r) =>
          new Promise<void>((done) => {
            if (r.height_in == null) {
              out[r.id] = true;
              return done();
            }
            if (!r.cutout_url) return done();
            const known = num(r.cutout_aspect);
            if (known) {
              flag(r, known);
              return done();
            }
            const img = new Image();
            img.onload = () => {
              flag(r, img.naturalWidth / img.naturalHeight);
              done();
            };
            img.onerror = () => done();
            img.src = src(r.cutout_url);
          }),
      ),
    ).then(() => live && setFlags(out));
    return () => {
      live = false;
    };
  }, [rows]);

  const needle = search.trim().toLowerCase();
  const shown = useMemo(
    () =>
      (rows ?? [])
        .filter((r) => show === 'all' || flags[r.id])
        .filter((r) => !needle || `${r.name} ${r.artist}`.toLowerCase().includes(needle)),
    [rows, show, flags, needle],
  );
  if (!rows) return <p className="note">Loading…</p>;
  const nFlagged = Object.values(flags).filter(Boolean).length;

  return (
    <section className="card">
      <h2>Piece sizes</h2>
      <p className="note">
        Listings often give sizes in no fixed order, so the planner matches the numbers to each picture's shape. {nFlagged} piece{nFlagged === 1 ? '' : 's'} could use a look. "Looks right"
        saves the size the planner shows; "Change size" lets you type it. Saved sizes are never overwritten by the store sync.
      </p>
      <div className="row wrapgap toolbar">
        <div className="seg2" role="group" aria-label="Show">
          <button aria-pressed={show === 'check'} onClick={() => setShow('check')}>
            Needs a look
          </button>
          <button aria-pressed={show === 'all'} onClick={() => setShow('all')}>
            All pieces
          </button>
        </div>
        <input className="search" type="search" placeholder="Search pieces or artists" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {shown.length === 0 ? (
        <p className="note">{Object.keys(flags).length ? 'Nothing to check. Every size looks right.' : 'Checking sizes…'}</p>
      ) : (
        <ul className="piece-rows">
          {shown.map((r) => (
            <SizeRowView key={`${r.id}-${r.dims_status}-${r.height_in}`} r={r} db={db} onSaved={load} />
          ))}
        </ul>
      )}
    </section>
  );
}
