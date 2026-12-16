import { canFloat, frameWords } from '../lib/floatFrame';
import { useEffect } from 'react';
import type { Product } from '../lib/types';
import { track } from '../lib/track';
import { shopLink } from '../lib/shopLink';

export const sizeLine = (p: Product) =>
  p.sizeText || [`${p.heightIn}" H`, p.widthIn ? `${p.widthIn}" W` : '', p.depthIn ? `${p.depthIn}" D` : ''].filter(Boolean).join(' x ');

/** Full details for one piece, opened from the list or by tapping a piece on the photo. */
export function ProductDetails({ product: p, onClose, onAdd }: { product: Product; onClose: () => void; onAdd?: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="pd-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card details">
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <div className="details-img">
          <img src={p.cutout} alt={p.name} />
        </div>
        <div>
          <p className="eyebrow">{p.artist}</p>
          <h2 id="pd-title">{p.name}</h2>
          {p.price && <p className="price">{p.price}</p>}
          <p className="note">
            <b>Size:</b> {sizeLine(p)}
          </p>
          {canFloat(p) && (
            <p className="note">
              <b>Floating frame:</b> you can try this piece in a pine, cherry, maple or walnut floating frame on your photo. {frameWords(p)}. Frames are ordered through a live consult.
            </p>
          )}
          {p.description && <p className="desc">{p.description}</p>}
          <div className="row wrapgap">
            <a className="btn primary" href={shopLink(p.url, 'details')} target="_blank" rel="noopener" onClick={() => track('shop_clicked', p.id, { from: 'details' })}>
              Shop this piece
            </a>
            {onAdd && (
              <button className="btn" onClick={onAdd}>
                Add to my photo
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
