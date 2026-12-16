import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { frameTier } from '../lib/floatFrame';

interface Row {
  id: string; name: string; artist: string; height_in: number | null; width_in: number | null;
  float_frame: boolean; description: string | null; image_url: string | null;
}

const thumb = (u: string | null) => (u && /wixstatic\.com/.test(u) ? `${u}/v1/fit/w_128,h_128,q_80/file.jpg` : u);
const looksCanvas = (d: string | null) => /\bcanvas\b|\bpanel\b|cradled/i.test(d ?? '') && !/\bprint\b|on paper|framed/i.test(d ?? '');

/**
 * Floating frames: which wall pieces offer one in the planner. Only pieces up to 24 x 24 can,
 * because that's the largest Thames Workshop size on the price list.
 */
export function FloatFrames({ db }: { db: SupabaseClient }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState('');
  const [show, setShow] = useState<'on' | 'all'>('on');

  const load = () =>
    db.from('products')
      .select('id,name,artist,height_in,width_in,float_frame,description,image_url')
      .eq('active', true).eq('available', true).eq('kind', 'wall')
      .order('artist').order('name')
      .then(({ data, error }) => {
        if (error) setMsg(error.message);
        else setRows(((data ?? []) as Row[]).filter((r) => frameTier(Number(r.width_in ?? 0), Number(r.height_in ?? 0))));
      });
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = async (r: Row, on: boolean) => {
    setMsg('');
    const { error } = await db.from('products').update({ float_frame: on }).eq('id', r.id);
    if (error) return setMsg(`Couldn't save ${r.name}: ${error.message}`);
    setMsg(`${r.name}: ${on ? 'floating frame offered' : 'no floating frame'}.`);
    setRows((l) => l && l.map((x) => (x.id === r.id ? { ...x, float_frame: on } : x)));
  };

  if (!rows) return msg ? <p className="error">{msg}</p> : null;
  const shown = show === 'on' ? rows.filter((r) => r.float_frame) : rows;
  return (
    <section className="card">
      <h2>Floating frames</h2>
      <p className="note small">
        Customers can try these pieces in a Thames Workshop floating frame (pine, cherry, maple or walnut). Only wall pieces up to 24 x 24
        are listed. Pieces marked "canvas or panel" say so in their listing.
      </p>
      <div className="seg2" role="group" aria-label="Show">
        <button aria-pressed={show === 'on'} onClick={() => setShow('on')}>Offered ({rows.filter((r) => r.float_frame).length})</button>
        <button aria-pressed={show === 'all'} onClick={() => setShow('all')}>All that fit ({rows.length})</button>
      </div>
      {msg && <p className="note small" role="status">{msg}</p>}
      <ul className="tray">
        {shown.map((r) => (
          <li key={r.id}>
            <img src={thumb(r.image_url) ?? ''} alt="" loading="lazy" />
            <div>
              <b>{r.name}</b>
              <small>
                {r.artist} · {Number(r.height_in)} x {Number(r.width_in)}"{looksCanvas(r.description) ? ' · canvas or panel' : ''}
              </small>
            </div>
            <label className="row">
              <input type="checkbox" checked={r.float_frame} onChange={(e) => set(r, e.target.checked)} /> Offer
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
