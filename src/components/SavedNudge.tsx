import { useEffect, useMemo } from 'react';
import { SHIPPING_NOTE } from '../lib/shipping';
import type { Product } from '../lib/types';
import { track } from '../lib/track';
import { shopLink } from '../lib/shopLink';

interface Props {
  picture: Blob;
  /** 'shared' when the phone's share sheet sent it, 'downloaded' when it went to Downloads. */
  how: 'shared' | 'downloaded';
  pieces: { product: Product; count: number }[];
  total: number | null;
  onConsult: () => void;
  onClose: () => void;
}

/** Shown right after Save picture: the pieces in the picture with their shop links, and a consult. */
export function SavedNudge({ picture, how, pieces, total, onConsult, onClose }: Props) {
  const src = useMemo(() => URL.createObjectURL(picture), [picture]);
  useEffect(() => () => URL.revokeObjectURL(src), [src]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="sn-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card saved-nudge">
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 id="sn-title">{how === 'shared' ? 'Your picture is on its way' : 'Your picture is saved'}</h2>
        <p className="note">{how === 'shared' ? 'Sent from your phone.' : 'Look for it in your downloads.'}</p>
        <img className="saved-pic" src={src} alt="Your room with the pieces you placed" />

        <h3>{pieces.length === 1 ? 'The piece in your picture' : 'The pieces in your picture'}</h3>
        <ul className="saved-list">
          {pieces.map(({ product: p, count }) => (
            <li key={p.id}>
              <img src={p.thumb ?? p.cutout} alt="" decoding="async" />
              <span className="name">
                <b>{p.name}</b>
                <span className="note small">
                  {p.artist}
                  {count > 1 ? ` · ${count} of them` : ''}
                </span>
              </span>
              <span className="price">{p.price ?? ''}</span>
              <a className="btn small primary" href={shopLink(p.url, 'after save')} target="_blank" rel="noopener" onClick={() => track('shop_clicked', p.id, { from: 'after save' })}>
                Shop
              </a>
            </li>
          ))}
        </ul>
        {total != null && pieces.length > 1 && (
          <p className="total">
            Together: <b>${total.toLocaleString(undefined, { maximumFractionDigits: 2 })}</b>
          </p>
        )}
        <p className="note small ship-note">{SHIPPING_NOTE}</p>

        <div className="consult-nudge">
          <p>
            <b>Not sure yet?</b> Book a live consult and we'll look at your room with you, by video, phone or in person.
          </p>
          <div className="row wrapgap">
            <button className="btn primary" onClick={onConsult}>
              Book a live consult
            </button>
            <button className="btn" onClick={onClose}>
              Keep arranging
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
