import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { frameTier } from '../lib/floatFrame';

type Kind = 'float' | 'frame';

interface Row {
  id: string; name: string; artist: string; height_in: number | null; width_in: number | null;
  float_frame: boolean; frame_kind: Kind | null; description: string | null; image_url: string | null; cutout_url: string | null;
}

const thumb = (u: string | null) => (u && /wixstatic\.com/.test(u) ? `${u}/v1/fit/w_128,h_128,q_80/file.jpg` : u);
const src = (r: Row) => (r.cutout_url ? (/^(https?:)?\//.test(r.cutout_url) ? r.cutout_url : `../${r.cutout_url}`) : thumb(r.image_url));
const looksCanvas = (d: string | null) => /\bcanvas\b|\bpanel\b|cradled/i.test(d ?? '') && !/\bprint\b|on paper|framed/i.test(d ?? '');
const looksFramed = (r: Row) => /\bframed\b/i.test(`${r.name} ${r.description ?? ''}`);
const looksPrint = (r: Row) => /\bprint\b|gicl[eé]e|on paper|edition|photograph/i.test(`${r.name} ${r.description ?? ''}`);
const kindOf = (r: Row): Kind | null => r.frame_kind ?? (r.float_frame ? 'float' : null);
const fits = (r: Row) => !!frameTier(Number(r.width_in ?? 0), Number(r.height_in ?? 0));

/** Frames: pick which wall pieces offer a Thames floating frame, or a picture frame and mat, in the planner. */
export function FloatFrames({ db }: { db: SupabaseClient }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState('');
  const [show, setShow] = useState<'on' | 'fit' | 'all'>('on');
  const [q, setQ] = useState('');

  useEffect(() => {
    db.from('products')
      .select('id,name,artist,height_in,width_in,float_frame,frame_kind,description,image_url,cutout_url')
      .eq('active', true).eq('available', true).eq('kind', 'wall')
      .order('artist').order('name')
      .then(({ data, error }) => {
        if (error) setMsg(error.message);
        else setRows((data ?? []) as Row[]);
      });
  }, [db]);

  const set = async (r: Row, kind: Kind | null) => {
    setMsg('');
    const { error } = await db.from('products').update({ frame_kind: kind, float_frame: kind === 'float' }).eq('id', r.id);
    if (error) return setMsg(`Couldn't save ${r.name}: ${error.message}`);
    const words = kind === 'float' ? 'Thames floating frame offered' : kind === 'frame' ? 'frame and mat offered' : 'no frame offered';
    setMsg(`${r.name}: ${words}. Customers see this the next time they open Envision.`);
    setRows((l) => l && l.map((x) => (x.id === r.id ? { ...x, frame_kind: kind, float_frame: kind === 'float' } : x)));
  };

  if (!rows) return msg ? <p className="error">{msg}</p> : <p className="note">Loading…</p>;
  const needle = q.trim().toLowerCase();
  const shown = rows
    .filter((r) => (show === 'on' ? kindOf(r) != null : show === 'fit' ? fits(r) : true))
    .filter((r) => !needle || `${r.name} ${r.artist}`.toLowerCase().includes(needle));
  return (
    <section className="card">
      <h2>Frames</h2>
      <p className="note small">
        Pick a frame for each piece. <b>Floating frame</b> lets customers try a Thames Workshop floating frame (pine, cherry, maple or walnut,
        with prices); it fits canvas and panel pieces up to 24 x 24, the largest size on their price list. <b>Frame and mat</b> lets them try a
        black, white, natural wood, silver or gold frame with a white mat, for prints; there's no price, and they're asked to talk it through at
        a consult. Click a picture to see it large.
      </p>
      <div className="row wrapgap toolbar">
        <div className="seg3" role="group" aria-label="Show">
          <button aria-pressed={show === 'on'} onClick={() => setShow('on')}>Offered ({rows.filter((r) => kindOf(r) != null).length})</button>
          <button aria-pressed={show === 'fit'} onClick={() => setShow('fit')}>Fit a floating frame ({rows.filter(fits).length})</button>
          <button aria-pressed={show === 'all'} onClick={() => setShow('all')}>All wall pieces ({rows.length})</button>
        </div>
        <input className="search" type="search" placeholder="Search pieces or artists" aria-label="Search pieces or artists" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {msg && <p className="note small" role="status">{msg}</p>}
      {shown.length === 0 ? (
        <p className="note">Nothing here.</p>
      ) : (
        <ul className="tray">
          {shown.map((r) => {
            const ok = fits(r);
            const size = r.height_in && r.width_in ? `${Number(r.height_in)} x ${Number(r.width_in)}"` : 'no size yet';
            return (
              <li key={r.id}>
                <img src={src(r) ?? ''} alt="" loading="lazy" />
                <div>
                  <b>{r.name}</b>
                  <small>
                    {r.artist} · {size}
                    {looksCanvas(r.description) ? ' · canvas or panel' : ''}
                    {looksPrint(r) ? ' · looks like a print' : ''}
                    {looksFramed(r) ? ' · listing says framed' : ''}
                    {!ok ? (r.height_in && r.width_in ? ' · too big for a floating frame' : ' · add its size for a floating frame') : ''}
                  </small>
                </div>
                <label className="frame-pick">
                  <span className="sr-only">Frame for {r.name}</span>
                  <select value={kindOf(r) ?? ''} onChange={(e) => set(r, (e.target.value || null) as Kind | null)}>
                    <option value="">No frame</option>
                    <option value="float" disabled={!ok && kindOf(r) !== 'float'}>
                      Floating frame (Thames)
                    </option>
                    <option value="frame">Frame and mat</option>
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
