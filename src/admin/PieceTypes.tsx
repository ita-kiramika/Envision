import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

interface TypeRow {
  id: string; name: string; artist: string; kind: 'wall' | 'object'; kind_status: string;
  kind_note: string | null; kind_auto_at: string | null; image_url: string | null; product_url: string;
}

const WEEK = 7 * 864e5;
const typeWords = (k: string) => (k === 'wall' ? 'Hangs on a wall' : 'Stands on a surface');
const thumb = (u: string | null) => (u && /wixstatic\.com/.test(u) ? `${u}/v1/fit/w_128,h_128,q_80/file.jpg` : u);

/**
 * Piece types. The store sync sets a type on its own when the listing makes it clear.
 * This lists the pieces still waiting for you, and the ones the sync set this past week, so you can check them.
 */
export function PieceTypes({ db, onCount }: { db: SupabaseClient; onCount?: (n: number) => void }) {
  const [rows, setRows] = useState<TypeRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const load = () =>
    db
      .from('products')
      .select('id,name,artist,kind,kind_status,kind_note,kind_auto_at,image_url,product_url')
      .eq('available', true)
      .eq('active', true)
      .in('kind_status', ['guess', 'auto'])
      .order('artist')
      .order('name')
      .then(({ data }) => {
        const r = (data as TypeRow[]) ?? [];
        setRows(r);
        onCount?.(r.filter((x) => x.kind_status === 'guess').length);
      });
  useEffect(() => {
    load();
  }, []);

  const set = async (p: TypeRow, kind: 'wall' | 'object') => {
    setBusy(p.id);
    setMsg('');
    const { error } = await db.rpc('admin_set_kind', { p_id: p.id, p_kind: kind });
    setBusy(null);
    if (error) return setMsg(`Couldn't save ${p.name}: ${error.message}`);
    setMsg(
      kind !== p.kind || p.kind_status === 'guess'
        ? `${p.name}: ${typeWords(kind).toLowerCase()}. Its picture is being made and shows in the planner in about a minute.`
        : `${p.name}: saved.`,
    );
    load();
  };

  if (!rows) return null;
  const waiting = rows.filter((r) => r.kind_status === 'guess');
  const recent = rows.filter((r) => r.kind_status === 'auto' && r.kind_auto_at && Date.now() - Date.parse(r.kind_auto_at) < WEEK);
  if (!waiting.length && !recent.length && !msg) return null;

  const row = (p: TypeRow, auto: boolean) => (
    <li key={p.id}>
      <div className="thumb">{p.image_url ? <img src={thumb(p.image_url)!} alt="" /> : <span>No photo</span>}</div>
      <div>
        <b>{p.name}</b>
        <small>
          {p.artist} · <a href={p.product_url} target="_blank" rel="noopener">listing</a>
          {auto && <> · set to <b>{typeWords(p.kind).toLowerCase()}</b> because the {p.kind_note}</>}
        </small>
      </div>
      <div className="row wrapgap">
        {auto ? (
          <>
            <button className="btn small primary" disabled={busy === p.id} onClick={() => set(p, p.kind)}>Looks right</button>
            <button className="btn small" disabled={busy === p.id} onClick={() => set(p, p.kind === 'wall' ? 'object' : 'wall')}>
              {p.kind === 'wall' ? 'It stands on a surface' : 'It hangs on a wall'}
            </button>
          </>
        ) : (
          <>
            <button className="btn small" disabled={busy === p.id} onClick={() => set(p, 'wall')}>Hangs on a wall</button>
            <button className="btn small" disabled={busy === p.id} onClick={() => set(p, 'object')}>Stands on a surface</button>
          </>
        )}
      </div>
    </li>
  );

  return (
    <section className="card">
      <h2>New pieces</h2>
      <p className="note">
        New store pieces show in the planner once their type is known. The store sync sets it on its own when the listing
        makes it clear. Pieces it couldn't tell wait here for you.
      </p>
      {msg && <p className="note ok">{msg}</p>}
      {waiting.length > 0 && (
        <>
          <h3>Waiting for you ({waiting.length})</h3>
          <ul className="piece-rows">{waiting.map((p) => row(p, false))}</ul>
        </>
      )}
      {recent.length > 0 && (
        <>
          <h3>Set on its own this week ({recent.length})</h3>
          <p className="note">These are already in the planner. A quick look is enough.</p>
          <ul className="piece-rows">{recent.map((p) => row(p, true))}</ul>
        </>
      )}
    </section>
  );
}
