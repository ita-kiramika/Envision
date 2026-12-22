import { ConsultTip } from './ConsultTip';
import type { Product } from '../lib/types';
import { num } from '../lib/floatFrame';
import { CloseupButton } from './FrameChooser';
import { DEFAULT_FRAMING, FINISHES, FLOAT_MIN, MATS, MAT_MAX, MAT_MIN, MAT_STEP, framingLabel, framingWords, type Framing } from '../lib/pictureFrame';

interface Props {
  product: Product;
  aspect?: number;
  framing?: Framing;
  onChange: (f: Framing | undefined) => void;
  /** The on-photo toolbar: shorter words. */
  compact?: boolean;
  /** Show the framed piece large on its own. */
  onCloseup?: () => void;
}

/** Metal finishes get a little shine on their swatch, so silver and gold read as metal. */
const swatch = (id: string, face: string, light: string) =>
  id === 'silver' || id === 'gold' ? `linear-gradient(135deg, ${face} 0%, ${light} 45%, ${face} 70%)` : face;

/** "Try it framed": frame finish, mat shade and mat width, shown on the photo. Framing is arranged at a consult. */
export function FramingChooser({ product, aspect, framing, onChange, compact, onCloseup }: Props) {
  const f = framing;
  const start = product.framingDefault ?? DEFAULT_FRAMING;
  const set = (patch: Partial<Framing>) => onChange({ ...(f ?? start), ...patch });
  return (
    <div className={`frame-chooser framing${compact ? ' compact' : ''}`}>
      <div className="frame-head">
        <button className={`btn small frame-toggle${f ? ' on' : ''}`} aria-pressed={!!f} onClick={() => onChange(f ? undefined : start)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="1" />
            <rect x="6.5" y="6.5" width="11" height="11" />
            <rect x="9" y="9" width="6" height="6" />
          </svg>
          {f ? 'Remove frame' : 'Try it framed'}
        </button>
      </div>
      {f && (
        <>
          <div className="framing-row">
            <span className="framing-label">Frame</span>
            <span className="woods-mini" role="radiogroup" aria-label="Frame finish">
              {FINISHES.map((x) => (
                <button
                  key={x.id}
                  role="radio"
                  aria-checked={f.finish === x.id}
                  aria-label={x.name}
                  title={x.name}
                  className="wood-dot"
                  style={{ background: swatch(x.id, x.face, x.light), borderColor: x.edge }}
                  onClick={() => set({ finish: x.id })}
                />
              ))}
            </span>
          </div>
          <div className="framing-row">
            <span className="framing-label">Inside</span>
            <span className="seg" role="radiogroup" aria-label="Inside the frame">
              <button role="radio" aria-checked={!!f.mat && !f.float} onClick={() => set({ mat: f.mat ?? 'soft', float: false, matIn: Math.max(f.matIn, MAT_MIN) })}>
                Mat
              </button>
              <button role="radio" aria-checked={!!f.mat && !!f.float} onClick={() => set({ mat: f.mat ?? 'soft', float: true })}>
                Float
              </button>
              <button role="radio" aria-checked={!f.mat} onClick={() => set({ mat: null, float: false })}>
                None
              </button>
            </span>
          </div>
          {f.mat && (
            <div className="framing-row">
              <span className="framing-label">{f.float ? 'Backing' : 'Mat'}</span>
              <span className="woods-mini" role="radiogroup" aria-label={f.float ? 'Backing board' : 'Mat'}>
                {MATS.map((m) => (
                  <button
                    key={m.id}
                    role="radio"
                    aria-checked={f.mat === m.id}
                    aria-label={m.name}
                    title={m.name}
                    className="wood-dot mat-dot"
                    style={{ background: m.color }}
                    onClick={() => set({ mat: m.id })}
                  />
                ))}
              </span>
            </div>
          )}
          {f.mat && (
            <label className="framing-row mat-width">
              <span className="framing-label">{f.float ? 'Space' : 'Mat width'}</span>
              <input
                type="range"
                min={f.float ? FLOAT_MIN : MAT_MIN}
                max={MAT_MAX}
                step={MAT_STEP}
                value={f.matIn}
                onChange={(e) => set({ matIn: Number(e.target.value), matInY: undefined })}
                aria-valuetext={`${num(f.matIn)} inches${f.float ? ' between the frame and the piece' : ''}`}
              />
              <output>{num(f.matIn)}"</output>
            </label>
          )}
          {f.mat && f.float && !compact && (
            <p className="note small">The piece sits raised inside the frame with no mat, so it casts a soft shadow on the backing.</p>
          )}
          <p className="note small frame-size">
            {framingLabel(f)}. {framingWords(product, aspect, f)}.
          </p>
          {product.framedPrice != null && (
            <p className="note small framed-price">
              <b>Framed by the artist: ${product.framedPrice.toLocaleString()}</b>
              {product.priceNum != null && product.framedPrice > product.priceNum && <> (${(product.framedPrice - product.priceNum).toLocaleString()} more than unframed)</>}.
              {' '}Choose Framed when you buy it in the shop.
            </p>
          )}
          {onCloseup && <CloseupButton onClick={onCloseup} />}
          {!compact && product.framedPrice == null && (
            <p className="note small">
              This shows the look. We don't sell frames online yet, so we'll recommend a frame and mat or float for this piece and help you get it during a
              live consult.
            </p>
          )}
        </>
      )}
      <ConsultTip />
    </div>
  );
}
