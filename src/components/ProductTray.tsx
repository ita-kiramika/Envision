import { canAddAnother } from '../lib/api';
import { useState } from 'react';
import type { Placed, Product } from '../lib/types';
import { sizeLine } from './ProductDetails';
import { sizeLabel } from '../lib/scale';
import { track } from '../lib/track';
import { shopLink } from '../lib/shopLink';
import { canFloat, type Wood } from '../lib/floatFrame';
import { FrameChooser } from './FrameChooser';
import { FramingChooser } from './FramingChooser';
import { canFrame, type Framing } from '../lib/pictureFrame';
import { PieceFilters } from './PieceFilters';
import { ArMark } from './ArMark';
import { activeCount, applyFilters, NO_FILTERS, sortPieces, type Filters, type SortKey } from '../lib/pieceFilters';

interface Props {
  products: Product[];
  placed: Placed[];
  selected: string | null;
  onAdd: (productId: string) => void;
  onRemove: (uid: string) => void;
  onNudge: (uid: string, pct: number) => void;
  onDetails: (productId: string) => void;
  onAngle: (uid: string, deg: number) => void;
  onAutoAngle: (uid: string) => Promise<number | undefined>;
  onFrame: (uid: string, wood: Wood | undefined, float?: number) => void;
  onFraming: (uid: string, f: Framing | undefined) => void;
  aspects?: Record<string, number>;
  onCloseup?: (uid: string) => void;
  /** Filters Kiramika hid in admin. */
  hiddenFilters?: string[];
  /** Phones with an AR view: open a piece at true size in the room through the camera. */
  onInRoom?: (productId: string) => void;
  /** Start screen list: no photo yet, so each piece only opens in the room. */
  arOnly?: boolean;
}

export function ProductTray({ products, placed, selected, onAdd, onRemove, onNudge, onDetails, onAngle, onAutoAngle, onFrame, onFraming, onCloseup, aspects = {}, hiddenFilters = [], onInRoom, arOnly = false }: Props) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'object' | 'wall'>('all');
  const [angleNote, setAngleNote] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<SortKey>('featured');
  const sel = placed.find((p) => p.uid === selected);
  const selProduct = sel && products.find((p) => p.id === sel.productId);
  const needle = q.trim().toLowerCase();
  const ofKind = products.filter((p) => kind === 'all' || (p.kind ?? 'object') === kind);
  const shown = sortPieces(
    applyFilters(ofKind, filters, hiddenFilters)
      .filter((p) => !needle || `${p.name} ${p.artist}`.toLowerCase().includes(needle)),
    sort,
  );
  const narrowed = shown.length < ofKind.length && (activeCount(filters, hiddenFilters) > 0 || !!needle);
  const hasWall = products.some((p) => p.kind === 'wall');

  return (
    <div className={arOnly ? 'ar-tray' : 'card'}>
      {!arOnly && <h2>Choose pieces</h2>}
      {sel && selProduct && (
        <div className="selected" id="selected-piece">
          <div className="sel-head">
            <img src={selProduct.thumb ?? selProduct.cutout} alt="" decoding="async" />
            <div>
              <b>{selProduct.name}</b>
              <small>
                {selProduct.artist}
                {selProduct.price ? ` · ${selProduct.price}` : ''}
              </small>
              <small>{sizeLine(selProduct)}</small>
            </div>
          </div>
          <div className="row wrapgap">
            <button className="btn small" onClick={() => onDetails(selProduct.id)}>
              Details
            </button>
            <a className="btn small primary" href={shopLink(selProduct.url, 'selected piece')} target="_blank" rel="noopener" onClick={() => track('shop_clicked', selProduct.id, { from: 'selected piece' })}>
              Shop
            </a>
            <button className="link" onClick={() => onRemove(sel.uid)}>
              Remove from photo
            </button>
          </div>
          <label className="field">
            <span>
              Size fine-tune: {sel.nudge > 0 ? '+' : ''}
              {sel.nudge}%
            </span>
            <input type="range" min={-30} max={30} step={1} value={sel.nudge} onChange={(e) => onNudge(sel.uid, +e.target.value)} />
          </label>
          <p className="note small">0% is the listed size at your measured scale. You can also tap the piece on your photo.</p>
          {selProduct.kind === 'wall' && (
            <>
              <label className="field">
                <span>
                  Wall angle: {sel.angle ? `${Math.abs(sel.angle)}° ${sel.angle > 0 ? 'right side farther' : 'left side farther'}` : 'straight on'}
                </span>
                <input type="range" min={-60} max={60} step={1} value={sel.angle ?? 0} onChange={(e) => { setAngleNote(''); onAngle(sel.uid, +e.target.value); }} />
              </label>
              <div className="row wrapgap">
                <button
                  className="btn small"
                  onClick={async () => {
                    const d = await onAutoAngle(sel.uid);
                    setAngleNote(d ? `Matched the wall: ${Math.abs(d)}°.` : "Couldn't find the wall's lines here. Use the slider.");
                  }}
                >
                  Match the wall
                </button>
                <button className="link" onClick={() => { setAngleNote(''); onAngle(sel.uid, 0); }}>
                  Straight on
                </button>
              </div>
              {angleNote && <p className="note small">{angleNote}</p>}
            </>
          )}
          {canFloat(selProduct, aspects[selProduct.id]) && (
            <FrameChooser product={selProduct} aspect={aspects[selProduct.id]} wood={sel.frame} float={sel.float} onChange={(w, f) => onFrame(sel.uid, w, f)} onCloseup={onCloseup && sel.frame ? () => onCloseup(sel.uid) : undefined} />
          )}
          {canFrame(selProduct) && (
            <FramingChooser product={selProduct} aspect={aspects[selProduct.id]} framing={sel.framing} onChange={(f) => onFraming(sel.uid, f)} onCloseup={onCloseup && sel.framing ? () => onCloseup(sel.uid) : undefined} />
          )}
        </div>
      )}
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
      {products.length > 4 && (
        <PieceFilters products={ofKind} filters={filters} onFilters={setFilters} sort={sort} onSort={setSort} hidden={hiddenFilters} />
      )}
      {narrowed && shown.length > 0 && (
        <p className="note small" aria-live="polite">
          Showing {shown.length} of {ofKind.length} pieces.
        </p>
      )}
      {products.length === 0 ? (
        <p className="note">Loading pieces…</p>
      ) : (
        shown.length === 0 && (
          <p className="note">
            No pieces match.{' '}
            {activeCount(filters, hiddenFilters) > 0 && (
              <button className="link tight" onClick={() => setFilters(NO_FILTERS)}>
                Clear filters
              </button>
            )}
          </p>
        )
      )}
      <ul className="tray scroll-list">
        {shown.map((p) => {
          const count = placed.filter((x) => x.productId === p.id).length;
          return (
            <li key={p.id}>
              <img src={p.thumb ?? p.cutout} alt="" loading="lazy" decoding="async" />
              <div>
                <b>{p.name}</b>
                <small>
                  {p.artist} · {sizeLabel(p, aspects[p.id])}{p.price ? ` · ${p.price}` : ''}
                </small>
                {canFloat(p, aspects[p.id]) && (
                  <span className="frame-tag">
                    <FrameMark />
                    Floating frame available
                  </span>
                )}
                {canFrame(p) && (
                  <span className="frame-tag">
                    <FrameMark />
                    Try it framed
                  </span>
                )}
                <span className="item-links">
                  <button className="link tight" onClick={() => onDetails(p.id)}>
                    Details
                  </button>
                  {onInRoom && !arOnly && (
                    <button className="link tight ar-link" onClick={() => onInRoom(p.id)} aria-label={`See ${p.name} in my room with the camera`}>
                      <ArMark />
                      In my room
                    </button>
                  )}
                </span>
              </div>
              {arOnly && onInRoom ? (
                <button className="btn small ar-btn" onClick={() => onInRoom(p.id)} aria-label={`See ${p.name} in my room with the camera`}>
                  <ArMark />
                  In my room
                </button>
              ) : canAddAnother(p, count) ? (
                <button className="btn small" onClick={() => onAdd(p.id)} aria-label={count ? `Add another ${p.name} to my photo` : `Add ${p.name} to my photo`}>
                  {count ? 'Add another' : 'Add'}
                </button>
              ) : (
                <button className="btn small placed" onClick={() => onAdd(p.id)} aria-label={`${p.name} is one of a kind and already in your photo. Select it`} title="One of a kind, so it can go in your photo once">
                  In your photo
                </button>
              )}
            </li>
          );
        })}
      </ul>

    </div>
  );
}

/** A small picture-frame mark for anything about floating frames. */
function FrameMark() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="1.5" y="1.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="4.5" y="4.5" width="7" height="7" fill="currentColor" opacity="0.45" />
    </svg>
  );
}
