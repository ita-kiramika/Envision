import { useEffect, useRef, useState } from 'react';
import { signOut, type Account } from '../lib/account';
import { GoogleButton } from './GoogleButton';

function PersonIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" className="acct-icon">
      <circle cx="10" cy="7" r="3.4" />
      <path d="M3.5 17c.8-3.3 3.4-5 6.5-5s5.7 1.7 6.5 5" />
    </svg>
  );
}

/** Sign in from any screen: a small link in the header that opens Google's button in a panel. */
export function HeaderAccount({ account }: { account: Account }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Close once the sign-in (or sign-out) has happened, and on a click outside or Escape.
  useEffect(() => setOpen(false), [account.email]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (!account.ready) return null;
  const first = account.name?.split(/\s+/)[0] || 'Account';

  return (
    <div className="acct" ref={box}>
      <button
        className="acct-link"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={account.email ? `Signed in as ${account.email}` : 'Sign in'}
        onClick={() => {
          setErr(null);
          setOpen((o) => !o);
        }}
      >
        <PersonIcon />
        <span className="acct-label">{account.email ? first : 'Sign in'}</span>
      </button>
      {open && (
        <div className="acct-panel" role="dialog" aria-label={account.email ? 'Your account' : 'Sign in'}>
          {account.email ? (
            <>
              <p className="note small">
                Signed in as <b>{account.email}</b>. Your saved rooms and requests are on every device where you sign in.
                {account.syncing ? ' Saving…' : ''}
              </p>
              <button className="link" onClick={() => signOut().catch(() => undefined)}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <p className="note small">Sign in to keep your saved rooms and requests on your phone and computer.</p>
              {(err ?? account.error) && <p className="error">{err ?? account.error}</p>}
              <GoogleButton label="Sign in with Google" onError={setErr} />
              <p className="note small acct-fine">
                We only get your name and email from Google.{' '}
                <a href="/privacy/" target="_blank" rel="noopener">
                  Privacy policy
                </a>
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
