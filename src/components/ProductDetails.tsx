import { canFloat, frameWords } from '../lib/floatFrame';
import { SHIPPING_NOTE } from '../lib/shipping';
import { ThamesCredit } from './FrameChooser';
import { canFrame } from '../lib/pictureFrame';
import { useEffect } from 'react';
import type { Product } from '../lib/types';
import { track } from '../lib/track';
import { shopLink } from '../lib/shopLink';
import { ArMark } from './ArMark';

export const sizeLine = (p: Product) =>
  p.sizeText || [`${p.heightIn}" H`, p.widthIn ? `${p.widthIn}" W` : '', p.depthIn ? `${p.depthIn}" D` : ''].filter(Boolean).join(' x ');

/** Full details for one piece, opened from the list or by tapping a piece on the photo. */
export function ProductDetails({ product: p, onClose, onAdd, onInRoom, placedOnce }: { product: Product; onClose: () => void; onAdd?: () => void; onInRoom?: () => void; placedOnce?: boolean }) {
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
          {p.price && (
            <>
              <p className="price">{p.price}</p>
              <p className="note small ship-note">{SHIPPING_NOTE}</p>
            </>
          )}
          <p className="note">
            <b>Size:</b> {sizeLine(p)}
          </p>
          {canFrame(p) && (
            <p className="note">
              <b>Try it framed:</b> see this piece on your photo in a black, white, natural wood, silver or gold frame, with or without a white
              mat in the width you like. We don't sell frames online yet, so we'll recommend one and help you get it during a live consult.
            </p>
          )}
          {canFloat(p) && (
            <p className="note">
              <b>Floating frame by Thames Workshop:</b> you can try this piece in a pine, cherry, maple or walnut floating frame on your photo, with a 1/8", 3/8" or 3" float. {frameWords(p)} with a 1/8" float. Frames are ordered through a live consult.{' '}
              <ThamesCredit lead="About" />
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
            {onInRoom && (
              <button className="btn ar-btn" onClick={onInRoom}>
                <ArMark />
                See it in my room
              </button>
            )}
          </div>
          {placedOnce && <p className="note small">This piece is one of a kind and it's already in your photo.</p>}
        </div>
      </div>
    </div>
  );
}
