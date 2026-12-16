import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LEAF, SWIRL } from './KiramikaMark';

const KEY = 'envision-intro-seen';

/** Show the opening once per visit, and never to people who ask for less motion. */
function shouldShow() {
  try {
    if (new URLSearchParams(location.search).has('intro')) return true;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    return sessionStorage.getItem(KEY) !== '1';
  } catch {
    return false;
  }
}

type Phase = 'in' | 'open' | 'done';

/**
 * The full-page opening. Viewfinder corners close in around the Kiramika swirl as it spins in,
 * pinch once like a camera focusing, then open out to the edges of the screen while the page
 * rises in behind them. Any click or key skips ahead.
 */
export function Splash() {
  const [phase, setPhase] = useState<Phase>(() => (shouldShow() ? 'in' : 'done'));

  useEffect(() => {
    if (phase === 'done') return;
    const root = document.documentElement;
    if (phase === 'in') {
      root.classList.add('splash-on');
      const t = window.setTimeout(() => setPhase('open'), 2300);
      const skip = () => setPhase('open');
      window.addEventListener('keydown', skip);
      return () => {
        window.clearTimeout(t);
        window.removeEventListener('keydown', skip);
      };
    }
    root.classList.add('splash-open');
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      /* private mode: it just shows again next time */
    }
    const t = window.setTimeout(() => {
      root.classList.remove('splash-on', 'splash-open');
      setPhase('done');
    }, 1000);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === 'done') return null;
  // Drawn on the page body, outside the app, since the app itself fades and lifts in underneath.
  return createPortal(
    <div className={`splash ${phase}`} onClick={() => phase === 'in' && setPhase('open')} aria-hidden="true">
      <div className="splash-frame">
        <i className="sc sc0" />
        <i className="sc sc1" />
        <i className="sc sc2" />
        <i className="sc sc3" />
      </div>
      <div className="splash-mark">
        <svg viewBox="-12 -12 274 274" className="kr-mark">
          <path className="kr-leaf" d={LEAF} />
          <path className="kr-swirl" d={SWIRL} fillRule="evenodd" />
        </svg>
        <p className="splash-word">
          ENVISION
          <small>by Kiramika</small>
        </p>
      </div>
    </div>,
    document.body,
  );
}
