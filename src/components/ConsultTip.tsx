import { track } from '../lib/track';

export const CONSULT_EVENT = 'envision:open-consult';

/** Opens the live consult form from anywhere in the planner. */
export function openConsult(from: string) {
  track('consult_opened', null, { from });
  window.dispatchEvent(new CustomEvent(CONSULT_EVENT));
}

/** A plain line under the frame choices: a live consult is where to get a framing recommendation. */
export function ConsultTip() {
  return (
    <p className="consult-tip">
      Not sure which frame? Ask us for a framing recommendation in a{' '}
      <button className="link tight" onClick={() => openConsult('framing tip')}>
        live consult
      </button>
      .
    </p>
  );
}
