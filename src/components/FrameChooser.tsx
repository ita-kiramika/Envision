import { ConsultTip } from './ConsultTip';
import { useState } from 'react';

import type { Product } from '../lib/types';
import { DEFAULT_FLOAT, DEFAULT_WOOD, FLOATS, THAMES_URL, WOODS, canvasInches, floatLabel, framePrice, frameWords, woodName, type Wood } from '../lib/floatFrame';

interface Props {
  product: Product;
  aspect?: number;
  wood?: Wood;
  /** The float in inches (space between frame and piece). */
  float?: number;
  onChange: (w: Wood | undefined, float?: number) => void;
  /** The on-photo toolbar: shorter words. */
  compact?: boolean;
  /** Show the framed piece large on its own. */
  onCloseup?: () => void;
}

/** Opens the large view of a framed piece. */
export function CloseupButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="btn small closeup-btn" onClick={onClick} aria-label="See it larger" title="See it larger">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6" />
        <path d="M15 15l5 5M10.5 8v5M8 10.5h5" />
      </svg>
      <span className="cb-text">See it larger</span>
    </button>
  );
}


/** Thames Workshop's logo, linked to their site. Shows their name if the logo can't load. */
export function ThamesCredit({ lead = 'by' }: { lead?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <a className="thames-credit" href={THAMES_URL} target="_blank" rel="noopener" aria-label={`${lead} Thames Workshop (opens their site)`}>
      <span aria-hidden="true">{lead}</span>
      {broken ? (
        <b aria-hidden="true">Thames Workshop</b>
      ) : (
        <img src="partners/thames-workshop.jpg" alt="" width={65} height={20} onError={() => setBroken(true)} />
      )}
    </a>
  );
}

/** "Add a floating frame by Thames Workshop", the wood swatches with their prices, the float, and how the size changes. */
export function FrameChooser({ product, aspect, wood, float = DEFAULT_FLOAT, onChange, compact, onCloseup }: Props) {
  const s = canvasInches(product, aspect);
  const price = (w: Wood) => framePrice(s.w, s.h, w);
  const floats = (
    <div className="seg-float" role="radiogroup" aria-label="Space between frame and piece">
      <span aria-hidden="true">Float</span>
      {FLOATS.map((f) => (
        <button key={f.in} role="radio" aria-checked={float === f.in} onClick={() => onChange(wood, f.in)}>
          {f.label}
        </button>
      ))}
    </div>
  );
  return (
    <div className={`frame-chooser${compact ? ' compact' : ''}`}>
      <div className="frame-head">
        <button
          className={`btn small frame-toggle${wood ? ' on' : ''}`}
          aria-pressed={!!wood}
          onClick={() => onChange(wood ? undefined : DEFAULT_WOOD, float)}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="1" />
            <rect x="7" y="7" width="10" height="10" />
          </svg>
          {wood ? (compact ? 'Remove frame' : 'Remove floating frame') : 'Add a floating frame'}
        </button>
        <ThamesCredit />
      </div>
      {wood && compact && (
        <>
          <span className="woods-mini" role="radiogroup" aria-label="Frame wood">
            {WOODS.map((w) => (
              <button
                key={w.id}
                role="radio"
                aria-checked={wood === w.id}
                aria-label={`${w.name}, $${price(w.id)}`}
                title={w.name}
                className="wood-dot"
                style={{ background: w.face, borderColor: w.edge }}
                onClick={() => onChange(w.id, float)}
              />
            ))}
          </span>
          {floats}
          <p className="note small frame-size">
            {woodName(wood)} frame ${price(wood)}. {frameWords(product, aspect, float)}.
          </p>
          {onCloseup && <CloseupButton onClick={onCloseup} />}
        </>
      )}
      {wood && !compact && (
        <>
          <div className="woods" role="radiogroup" aria-label="Frame wood">
            {WOODS.map((w) => (
              <button key={w.id} role="radio" aria-checked={wood === w.id} className="wood" onClick={() => onChange(w.id, float)}>
                <span className="swatch" style={{ background: w.face, borderColor: w.edge }} aria-hidden="true" />
                <span>{w.name}</span>
                {price(w.id) != null && <small>${price(w.id)}</small>}
              </button>
            ))}
          </div>
          {floats}
          <p className="note small frame-size">{frameWords(product, aspect, float)}.</p>
          {onCloseup && <CloseupButton onClick={onCloseup} />}
          <p className="note small">
            {woodName(wood)} floating frame by Thames Workshop: ${price(wood)}, added to the piece's price. Their frames are 3/8" thick, and the
            piece sits inside with a {floatLabel(float)} space all around, so it looks like it floats. Request it from your cart, or talk it through in a live consult. Framing takes 3 to 4 weeks once the framer has the piece. Delivery in the 5 NYC boroughs is $75, or pick up free in Brooklyn.
          </p>
        </>
      )}
      <ConsultTip />
    </div>
  );
}
