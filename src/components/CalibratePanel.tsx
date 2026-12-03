import type { Calibration } from '../lib/types';
import { REFERENCE_OBJECTS, calibrationBaseY, calibrationPpi, labeled } from '../lib/scale';

interface Props {
  calibrations: Calibration[];
  active: number | null;
  onSelect: (i: number | null) => void;
  onChange: (c: Calibration[]) => void;
  onDone: () => void;
}

/**
 * Step 3. Draw first, then say what it was. Every line's height stays editable,
 * so picking the wrong preset is never a dead end.
 */
export function CalibratePanel({ calibrations, active, onSelect, onChange, onDone }: Props) {
  const cur = active != null ? calibrations[active] : null;
  const ready = labeled(calibrations).length > 0;
  const unlabeled = calibrations.findIndex((c) => !(c.inches > 0));

  const update = (i: number, patch: Partial<Calibration>) => onChange(calibrations.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const remove = (i: number) => {
    onChange(calibrations.filter((_, j) => j !== i));
    onSelect(null);
  };

  // Two lines that disagree wildly usually mean a wrong height was typed.
  let warn = '';
  const ls = labeled(calibrations);
  if (ls.length === 2) {
    const [a, b] = ls;
    const r = calibrationPpi(a) / calibrationPpi(b);
    const near = Math.abs(calibrationBaseY(a) - calibrationBaseY(b)) < 0.15 * Math.max(calibrationBaseY(a), calibrationBaseY(b));
    if (near && (r > 1.6 || r < 1 / 1.6)) warn = 'Your two lines disagree a lot for things at the same distance. Check that each height is right.';
  }

  return (
    <div className="card">
      <h2>Measure one thing</h2>
      <p className="note">This tells us how big things are in your photo, so each piece shows at its true size.</p>

      <ol className="guide">
        <li className={calibrations.length === 0 ? 'now' : 'done'}>
          Find something with a height you know, like a light switch, a door, or a table. Best if it sits near where the art will go.
        </li>
        <li className={calibrations.length === 0 ? '' : 'done'}>On the photo, drag a line from its top to its bottom.</li>
        <li className={cur && !(cur.inches > 0) ? 'now' : ready ? 'done' : ''}>Tell us what you measured.</li>
      </ol>

      {cur && active != null && (
        <div className="cal-edit">
          <b>Line {active + 1}: what did you measure?</b>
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
          <p className="note">
            Measure something <b>closer to or farther from the camera</b> than your first line, like the front edge of a table, a door or a chair seat.
            Then pieces get bigger as you drag them toward you and smaller as you push them back.
          </p>
          <p className="note small">Just drag on the photo to draw it.</p>
        </div>
      )}
      {labeled(calibrations).length === 2 && active == null && !warn && (
        <p className="note ok">Two lines set. Pieces will resize as you move them closer or farther.</p>
      )}
      {warn && <p className="error">{warn}</p>}
      {unlabeled >= 0 && active !== unlabeled && <p className="error">Line {unlabeled + 1} needs a height. Tap it to add one.</p>}

      {ready && labeled(calibrations).length === 1 && active == null ? (
        <div className="row wrapgap">
          <button className="btn" onClick={onDone}>
            Skip, keep one size
          </button>
        </div>
      ) : (
        <button className="btn primary" disabled={!ready} onClick={onDone}>
          Next: choose pieces
        </button>
      )}
    </div>
  );
}
