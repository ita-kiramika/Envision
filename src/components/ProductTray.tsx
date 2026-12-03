import { useState } from 'react';
import type { Placed, Product } from '../lib/types';

interface Props {
  products: Product[];
  placed: Placed[];
  selected: string | null;
  onAdd: (productId: string) => void;
  onRemove: (uid: string) => void;
  onNudge: (uid: string, pct: number) => void;
}

export function ProductTray({ products, placed, selected, onAdd, onRemove, onNudge }: Props) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'object' | 'wall'>('all');
  const sel = placed.find((p) => p.uid === selected);
  const selProduct = sel && products.find((p) => p.id === sel.productId);
  const needle = q.trim().toLowerCase();
  const shown = products
    .filter((p) => kind === 'all' || (p.kind ?? 'object') === kind)
    .filter((p) => !needle || `${p.name} ${p.artist}`.toLowerCase().includes(needle));
  const hasWall = products.some((p) => p.kind === 'wall');

  return (
    <div className="card">
      <h2>Step 4: Choose pieces</h2>
      {products.length > 4 && (
        <label className="field">
          <span>Search pieces or artists</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Vase, Golden, moonflask…" />
        </label>
      )}
      {hasWall && (
        <div className="seg3" role="group" aria-label="Show">
          {(['all', 'object', 'wall'] as const).map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === 'all' ? 'All' : k === 'object' ? 'For a surface' : 'For a wall'}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 && <p className="note">No pieces match.</p>}
      <ul className="tray scroll-list">
        {shown.map((p) => {
          const count = placed.filter((x) => x.productId === p.id).length;
          return (
            <li key={p.id}>
              <img src={p.cutout} alt="" />
              <div>
                <b>{p.name}</b>
                <small>
                  {p.artist} · {p.heightIn}" {p.kind === 'wall' ? 'high' : 'tall'}{p.price ? ` · ${p.price}` : ''}
                </small>
                <a href={p.url} target="_top" rel="noopener">
                  View piece
                </a>
              </div>
              <button className="btn small" onClick={() => onAdd(p.id)} aria-label={`Add ${p.name} to my photo`}>
                {count ? 'Add another' : 'Add'}
              </button>
            </li>
          );
        })}
      </ul>

      {sel && selProduct && (
        <div className="selected">
          <div className="row between">
            <b>{selProduct.name}</b>
            <button className="link" onClick={() => onRemove(sel.uid)}>
              Remove from photo
            </button>
          </div>
          <label className="field">
            <span>
              Size fine-tune: {sel.nudge > 0 ? '+' : ''}
              {sel.nudge}%
            </span>
            <input type="range" min={-15} max={15} step={1} value={sel.nudge} onChange={(e) => onNudge(sel.uid, +e.target.value)} />
          </label>
          <p className="note">0% is the listed size at your measured scale.</p>
        </div>
      )}
    </div>
  );
}
