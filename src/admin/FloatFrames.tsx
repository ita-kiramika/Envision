import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { frameTier } from '../lib/floatFrame';

interface Row {
  id: string; name: string; artist: string; height_in: number | null; width_in: number | null;
  float_frame: boolean; description: string | null; image_url: string | null; cutout_url: string | null;
}

const thumb = (u: string | null) => (u && /wixstatic\.com/.test(u) ? `${u}/v1/fit/w_128,h_128,q_80/file.jpg` : u);
const src = (r: Row) => (r.cutout_url ? (/^(https?:)?\//.test(r.cutout_url) ? r.cutout_url : `../${r.cutout_url}`) : thumb(r.image_url));
const looksCanvas = (d: string | null) => /\bcanvas\b|\bpanel\b|cradled/i.test(d ?? '') && !/\bprint\b|on paper|framed/i.test(d ?? '');
const looksFramed = (r: Row) => /\bframed\b/i.test(`${r.name} ${r.description ?? ''}`);
const fits = (r: Row) => !!frameTier(Number(r.width_in ?? 0), Number(r.height_in ?? 0));

/** Floating frames: pick which wall pieces offer one in the planner. */
export function FloatFrames({ db }: { db: SupabaseClient }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState('');
  const [show, setShow] = useState<'on' | 'fit' | 'all'>('fit');
  const [q, setQ] = useState('');

  useEffect(() => {
    db.from('products')
      .select('id,name,artist,height_in,width_in,float_frame,description,image_url,cutout_url')
      .eq('active', true).eq('available', true).eq('kind', 'wall')
      .order('artist').order('name')
      .then(({ data, error }) => {
        if (error) setMsg(error.message);
        else setRows((data ?? []) as Row[]);
      });
  }, [db]);

  const set = async (r: Row, on: boolean) => {
    setMsg('');
    const { error } = await db.from('products').update({ float_frame: on }).eq('id', r.id);
    if (error) return setMsg(`Couldn't save ${r.name}: ${error.message}`);
    setMsg(`${r.name}: ${on ? 'floating frame offered' : 'no floating frame'}. Customers see this the next time they open Envision.`);
    setRows((l) => l && l.map((x) => (x.id === r.id ? { ...x, float_frame: on } : x)));
  };

  if (!rows) return msg ? <p className="error">{msg}</p> : <p className="note">Loading…</p>;
  const needle = q.trim().toLowerCase();
  const shown = rows
    .filter((r) => (show === 'on' ? r.float_frame : show === 'fit' ? fits(r) : true))
    .filter((r) => !needle || `${r.name} ${r.artist}`.toLowerCase().includes(needle));
  return (
    <section className="card">
      <h2>Floating frames</h2>
      <p className="note small">
        Tick a piece to let customers try it in a Thames Workshop floating frame (pine, cherry, maple or walnut). A piece can have a frame
        if it's 24 x 24 or smaller, the largest size on the price list. Click a picture to see it large.
      </p>
      <div className="row wrapgap toolbar">
        <div className="seg3" role="group" aria-label="Show">
          <button aria-pressed={show === 'on'} onClick={() => setShow('on')}>Offered ({rows.filter((r) => r.float_frame).length})</button>
          <button aria-pressed={show === 'fit'} onClick={() => setShow('fit')}>Can have one ({rows.filter(fits).length})</button>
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
                    {looksFramed(r) ? ' · listing says framed' : ''}
                    {!ok ? (r.height_in && r.width_in ? ' · too big for the price list' : ' · add its size first') : ''}
                  </small>
                </div>
                <label className="row">
                  <input type="checkbox" checked={r.float_frame} disabled={!ok && !r.float_frame} onChange={(e) => set(r, e.target.checked)} /> Offer
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
