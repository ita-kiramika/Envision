import type { Product } from '../lib/types';
import { DEFAULT_WOOD, WOODS, framePrice, frameWords, pieceInches, woodName, type Wood } from '../lib/floatFrame';

interface Props {
  product: Product;
  aspect?: number;
  wood?: Wood;
  onChange: (w: Wood | undefined) => void;
  /** The on-photo toolbar: shorter words. */
  compact?: boolean;
}

/** "See it in a floating frame", the wood swatches with their prices, and how the size changes. */
export function FrameChooser({ product, aspect, wood, onChange, compact }: Props) {
  const s = pieceInches(product, aspect);
  const price = (w: Wood) => framePrice(s.w, s.h, w);
  return (
    <div className={`frame-chooser${compact ? ' compact' : ''}`}>
      <button
        className={`btn small frame-toggle${wood ? ' on' : ''}`}
        aria-pressed={!!wood}
        onClick={() => onChange(wood ? undefined : DEFAULT_WOOD)}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="1" />
          <rect x="7" y="7" width="10" height="10" />
        </svg>
        {wood ? 'Remove floating frame' : compact ? 'Try a floating frame' : 'See it in a floating frame'}
      </button>
      {wood && (
        <>
          <div className="woods" role="radiogroup" aria-label="Frame wood">
            {WOODS.map((w) => (
              <button
                key={w.id}
                role="radio"
                aria-checked={wood === w.id}
                className="wood"
                onClick={() => onChange(w.id)}
              >
                <span className="swatch" style={{ background: w.face, borderColor: w.edge }} aria-hidden="true" />
                <span>{w.name}</span>
                {price(w.id) != null && <small>${price(w.id)}</small>}
              </button>
            ))}
          </div>
          <p className="note small frame-size">{frameWords(product, aspect)}.</p>
          {!compact && (
            <p className="note small">
              {woodName(wood)} floating frame by Thames Workshop: ${price(wood)}, added to the piece's price. The canvas sits inside with a
              small gap all around, so it looks like it floats.
            </p>
          )}
        </>
      )}
    </div>
  );
}
