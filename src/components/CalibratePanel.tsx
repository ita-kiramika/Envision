import { useState } from 'react';
import type { Calibration } from '../lib/types';
import { REFERENCE_OBJECTS, calibrationPpi } from '../lib/scale';

interface Props {
  calibrations: Calibration[];
  pendingInches: number;
  setPendingInches: (n: number) => void;
  onRemove: (i: number) => void;
  onDone: () => void;
}

export function CalibratePanel({ calibrations, pendingInches, setPendingInches, onRemove, onDone }: Props) {
  const [refIdx, setRefIdx] = useState(0);
  const custom = REFERENCE_OBJECTS[refIdx].inches === 0;

  return (
    <div className="card">
      <h2>Step 3: Show us the scale</h2>
      <p className="note">
        Pick something in your photo with a known height, then drag a line from its top to its bottom. For the most accurate
        result, measure something on the same surface where the art will go.
      </p>

      <label className="field">
        <span>I'm measuring</span>
        <select
          value={refIdx}
          onChange={(e) => {
            const i = +e.target.value;
            setRefIdx(i);
            setPendingInches(REFERENCE_OBJECTS[i].inches);
          }}
        >
          {REFERENCE_OBJECTS.map((r, i) => (
            <option key={r.label} value={i}>
              {r.label}
              {r.inches ? ` (${r.inches}")` : ''}
            </option>
          ))}
        </select>
      </label>
      {custom && (
        <label className="field">
          <span>Its height in inches</span>
          <input type="number" inputMode="decimal" min={0.5} step={0.25} value={pendingInches || ''} onChange={(e) => setPendingInches(+e.target.value)} />
        </label>
      )}

      <ul className="cal-list">
        {calibrations.map((c, i) => (
          <li key={i}>
            <span>
              Line {i + 1}: {c.inches}" ({calibrationPpi(c).toFixed(1)} px per inch)
            </span>
            <button className="link" onClick={() => onRemove(i)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {calibrations.length === 1 && (
        <p className="note">Optional: draw a second line on something closer or farther away. Pieces will then resize as you move them toward or away from the camera.</p>
      )}
      {calibrations.length >= 2 && <p className="note">Two lines is the maximum. Remove one to redraw it.</p>}

      <button className="btn primary" disabled={calibrations.length === 0} onClick={onDone}>
        Next: place the art
      </button>
    </div>
  );
}
