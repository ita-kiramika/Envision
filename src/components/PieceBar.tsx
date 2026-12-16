import { forwardRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Placed, Product } from '../lib/types';
import type { Wood } from '../lib/floatFrame';
import { FrameChooser } from './FrameChooser';
import { FramingChooser } from './FramingChooser';
import type { Framing } from '../lib/pictureFrame';

interface Props {
  style: CSSProperties;
  product: Product;
  placed: Placed;
  sizeWords: string;
  onNudge?: (pct: number) => void;
  onAutoAngle?: () => Promise<number | undefined>;
  onStraight?: () => void;
  onDetails?: () => void;
  /** Phones with AR: see the piece at true size in the real room. */
  onInRoom?: () => void;
  onRemove?: () => void;
  /** Pieces that offer a floating frame. */
  onFrame?: (w: Wood | undefined, float?: number) => void;
  /** Pieces that offer a picture frame and mat. */
  onFraming?: (f: Framing | undefined) => void;
  aspect?: number;
  onClose: () => void;
}

const STEP = 3;

/** Controls that float next to the piece the person tapped on their photo. */
export const PieceBar = forwardRef<HTMLDivElement, Props>(function PieceBar(p, ref) {
  const [note, setNote] = useState('');
  const n = p.placed.nudge;
  return (
    <div ref={ref} className="piece-bar" style={p.style} role="toolbar" aria-label={`${p.product.name} controls`}>
      <div className="pb-head">
        <b>{p.product.name}</b>
        <span>{note || p.sizeWords}</span>
        <button className="pb-x" onClick={p.onClose} aria-label="Close these controls">
          ×
        </button>
      </div>
      <div className="pb-row">
        {p.onNudge && (
          <>
            <Tool label="Smaller" disabled={n <= -30} onClick={() => { setNote(''); p.onNudge!(n - STEP); }}>
              <path d="M5 12h14" />
            </Tool>
            <Tool label="Bigger" disabled={n >= 30} onClick={() => { setNote(''); p.onNudge!(n + STEP); }}>
              <path d="M5 12h14M12 5v14" />
            </Tool>
          </>
        )}
        {p.onAutoAngle && (
          <Tool
            label="Match wall"
            onClick={async () => {
              const d = await p.onAutoAngle!();
              setNote(d ? `Turned ${Math.abs(d)}° to match the wall` : 'Looks straight on here');
            }}
          >
            <path d="M4 6l7 2v12l-7-2zM11 8l9-3v12l-9 3" />
          </Tool>
        )}
        {p.onStraight && (
          <Tool label="Straight on" onClick={() => { setNote(''); p.onStraight!(); }}>
            <rect x="6" y="5" width="12" height="14" rx="1" />
          </Tool>
        )}
        {p.onInRoom && (
          <Tool label="In my room" onClick={p.onInRoom}>
            <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
            <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
          </Tool>
        )}
        {p.onDetails && (
          <Tool label="Details" onClick={p.onDetails}>
            <circle cx="12" cy="12" r="8" />
            <path d="M12 11v5M12 8h.01" />
          </Tool>
        )}
        {p.onRemove && (
          <Tool label="Remove" danger onClick={p.onRemove}>
            <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />
          </Tool>
        )}
      </div>
      {p.onFraming && <FramingChooser compact product={p.product} aspect={p.aspect} framing={p.placed.framing} onChange={p.onFraming} />}
      {p.onFrame && <FrameChooser compact product={p.product} aspect={p.aspect} wood={p.placed.frame} float={p.placed.float} onChange={p.onFrame} />}
    </div>
  );
});

function Tool(p: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button className={`pb-tool${p.danger ? ' danger' : ''}`} onClick={p.onClick} disabled={p.disabled}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        {p.children}
      </svg>
      <span>{p.label}</span>
    </button>
  );
}
