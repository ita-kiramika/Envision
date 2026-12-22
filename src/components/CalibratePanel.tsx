import { useEffect, useRef, useState } from 'react';
import type { Calibration } from '../lib/types';
import { REFERENCE_OBJECTS, labeled, scaleWarnings } from '../lib/scale';

type Ref = (typeof REFERENCE_OBJECTS)[number];

interface Props {
  doneLabel?: string;
  calibrations: Calibration[];
  active: number | null;
  room: { width: number; height: number };
  /** Opens the optional photo clean-up. */
  onCleanUp?: () => void;
  onSelect: (i: number | null) => void;
  onChange: (c: Calibration[]) => void;
  onDone: () => void;
  /** Inches for a line, guessed from the photo. Set once the guess is in, so measuring is optional. */
  guessInches?: (c: Calibration) => number | null;
  /** The photo guess is on its way. */
  guessing?: boolean;
  /** The photo couldn't be sized, so measuring is needed. */
  guessFailed?: boolean;
  /** They chose to measure themselves instead of waiting for the photo guess. */
  measuring?: boolean;
  onMeasure?: () => void;
}

/** Every size on the photo is an estimate (Ita, Dec 18): say so wherever sizes are set. */
export const ESTIMATE_NOTE = 'Sizes are estimates, so pieces may look a little bigger or smaller than they will in person.';

/** While the photo is being sized. After a while, say why it's slow. */
function Waiting({ onMeasure }: { onMeasure?: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 15_000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="card">
      <h2>Working out sizes from your photo</h2>
      <p className="note" role="status">
        {slow ? 'Still working. The first photo in a while can take up to a minute.' : 'This takes a few seconds. Then you go straight to your room.'}
      </p>
      <p className="note small estimate-bubble">{ESTIMATE_NOTE}</p>
      {onMeasure && (
        <p className="note small">
          <button className="link" onClick={onMeasure}>
            Measure one thing myself instead
          </button>
        </p>
      )}
    </div>
  );
}

const about = (n: number) => (n >= 30 ? `${Math.round(n)}` : `${Math.round(n * 2) / 2}`);

/** "What will you measure?" Big things first, since they give truer sizes. */
function Pick({ onPick }: { onPick: (r: Ref | null) => void }) {
  return (
    <div className="chips pick">
      {REFERENCE_OBJECTS.filter((r) => r.best).map((r) => (
        <button key={r.label} className="chip big" onClick={() => onPick(r)}>
          A {r.short} <span>{r.inches}"</span>
        </button>
      ))}
      <button className="chip big" onClick={() => onPick(null)}>
        Something else
      </button>
    </div>
  );
}

/**
 * Step 3. Say what you'll measure (a door is best), then draw it. Every line's height
 * stays editable, so picking the wrong thing is never a dead end.
 */
export function CalibratePanel(props: Props) {
  if (props.guessing && !props.measuring && props.calibrations.length === 0) return <Waiting onMeasure={props.onMeasure} />;
  return <Measure {...props} />;
}

function Measure({ calibrations, active, room, onCleanUp, onSelect, onChange, onDone, doneLabel, guessInches, guessing, guessFailed }: Props) {
  const cur = active != null ? calibrations[active] : null;
  const ready = labeled(calibrations).length > 0;
  const useGuess = !!guessInches && !ready && active == null;
  const curGuess = cur && guessInches ? guessInches(cur) : null;
  const unlabeled = calibrations.findIndex((c) => !(c.inches > 0));
  // What the next line will be. undefined: not asked yet; null: something else.
  const [plan, setPlan] = useState<Ref | null | undefined>(undefined);

  const update = (i: number, patch: Partial<Calibration>) => onChange(calibrations.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const remove = (i: number) => {
    onChange(calibrations.filter((_, j) => j !== i));
    onSelect(null);
  };

  // A line drawn after picking what it is gets that height right away.
  const prevLen = useRef(calibrations.length);
  useEffect(() => {
    const grew = calibrations.length > prevLen.current;
    prevLen.current = calibrations.length;
    if (!grew) return;
    const i = calibrations.length - 1;
    if (plan && !(calibrations[i].inches > 0)) update(i, { label: plan.label, inches: plan.inches });
    setPlan(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calibrations.length]);

  const warnings = scaleWarnings(calibrations, room);
  const drawNow = plan
    ? `Now drag on the photo from the bottom of the ${plan.short} to its very top.`
    : 'Now drag on the photo from the top of it to the bottom.';

  return (
    <div className="card">
      <h2>{guessInches ? 'Measure to fix the size' : 'Measure one thing'}</h2>
      <p className="note">
        {guessInches
          ? 'Sizes come from your photo. Measuring one thing you know, like a door, makes them closer.'
          : 'This tells us how big things are in your photo, so each piece shows close to its real size.'}
      </p>
      {guessing && <p className="note small" role="status">Working out sizes from your photo…</p>}
      {guessFailed && calibrations.length === 0 && (
        <p className="note small">We couldn't work out sizes from this photo, so measure one thing to set them.</p>
      )}
      {useGuess && (
        <div className="callout guess">
          <b>We've worked out sizes from your photo</b>
          <p className="note small">You can go straight to choosing pieces. For exact sizes, measure one thing below.</p>
          <button className="btn primary" onClick={onDone}>
            Use these sizes
          </button>
        </div>
      )}

      {calibrations.length === 0 && (
        <>
          {plan === undefined ? (
            <>
              <b>What can you see in your photo?</b>
              <p className="note small">A door is best. Bigger things give truer sizes, and near where the art will go is better still.</p>
              <Pick onPick={setPlan} />
            </>
          ) : (
            <div className="callout">
              <b>{drawNow}</b>
              <p className="note small">
                A magnifier shows up as you drag, so you can line up the ends.{' '}
                <button className="link" onClick={() => setPlan(undefined)}>
                  Change
                </button>
              </p>
            </div>
          )}
        </>
      )}

      {cur && active != null && (
        <div className="cal-edit">
          <b>Line {active + 1}: what did you measure?</b>
          {curGuess != null && curGuess > 0 && (
            <p className="note small guess-line">
              From your photo it looks about {about(curGuess)} inches.{' '}
              {!(cur.inches > 0) && (
                <button className="link" onClick={() => update(active, { label: 'Guessed from photo', inches: +about(curGuess) })}>
                  Use {about(curGuess)}"
                </button>
              )}
            </p>
          )}
          <div className="chips">
            {REFERENCE_OBJECTS.map((r) => (
              <button
                key={r.label}
                className="chip"
                aria-pressed={cur.label === r.label}
                onClick={() => update(active, { label: r.label, inches: r.inches })}
              >
                {r.label} <span>{r.inches}"</span>
              </button>
            ))}
          </div>
          <label className="field">
            <span>Height in inches (type your own if it's something else)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0.5}
              step={0.25}
              value={cur.inches > 0 ? cur.inches : ''}
              placeholder="e.g. 14"
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                const preset = REFERENCE_OBJECTS.find((r) => r.label === cur.label);
                update(active, { inches: n > 0 ? n : 0, label: preset && preset.inches === n ? cur.label : 'My measurement' });
              }}
            />
          </label>
          <p className="note small">Drag the dots on the photo to line up the ends exactly.</p>
          <div className="row between">
            <button className="link" onClick={() => remove(active)}>
              Delete this line
            </button>
            <button className="btn small" disabled={!(cur.inches > 0)} onClick={() => onSelect(null)}>
              Done
            </button>
          </div>
        </div>
      )}

      {calibrations.length > 0 && (
        <ul className="cal-list">
          {calibrations.map((c, i) => (
            <li key={i} className={i === active ? 'on' : ''}>
              <button className="cal-row" onClick={() => onSelect(i)}>
                Line {i + 1}: {c.inches > 0 ? `${c.label ?? 'My measurement'}, ${c.inches}"` : 'needs a height'}
              </button>
              <button className="link" onClick={() => remove(i)} aria-label={`Delete line ${i + 1}`}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      {ready && calibrations.length === 1 && active == null && (
        <div className="callout">
          <b>One more line, so pieces resize as you move them</b>
          {plan === undefined ? (
            <>
              <p className="note">
                Measure something <b>closer to or farther from the camera</b> than your first line, like the front edge of a table or a door
                across the room. Then pieces get bigger as you drag them toward you and smaller as you push them back.
              </p>
              <Pick onPick={setPlan} />
            </>
          ) : (
            <p className="note">
              {drawNow}{' '}
              <button className="link" onClick={() => setPlan(undefined)}>
                Change
              </button>
            </p>
          )}
        </div>
      )}
      {labeled(calibrations).length === 2 && active == null && warnings.length === 0 && (
        <p className="note ok">Two lines set. Pieces will resize as you move them closer or farther.</p>
      )}
      {warnings.map((w) => (
        <p key={w} className="error">
          {w}
        </p>
      ))}
      {unlabeled >= 0 && active !== unlabeled && <p className="error">Line {unlabeled + 1} needs a height. Tap it to add one.</p>}

      {onCleanUp && active == null && (
        <p className="note small">
          Something in the way, or photo too dark?{' '}
          <button className="link" onClick={onCleanUp}>
            Clean up photo
          </button>
        </p>
      )}

      {ready && labeled(calibrations).length === 1 && active == null ? (
        <div className="row wrapgap">
          <button className="btn" onClick={onDone}>
            Skip, keep one size
          </button>
        </div>
      ) : useGuess ? null : (
        <button className="btn primary" disabled={!ready} onClick={onDone}>
          {doneLabel ?? 'Next: choose pieces'}
        </button>
      )}
      <p className="note small estimate-bubble">{ESTIMATE_NOTE}</p>
    </div>
  );
}
