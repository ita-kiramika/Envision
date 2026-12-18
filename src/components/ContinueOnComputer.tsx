import { useState } from 'react';
import { signInWithGoogle, type Account } from '../lib/account';

/** After Google sign-in, Envision opens this room again (see App). */
export const REOPEN_KEY = 'envision-reopen-room';

/** Phones: take the photo here, then finish arranging on a computer through their account. */
export function ContinueOnComputer({ account, roomId, ready }: { account: Account; roomId: string | null; ready: boolean }) {
  const [going, setGoing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!account.ready || !roomId) return null;
  if (account.email) {
    return (
      <p className="note small continue-pc">
        <b>Finish on a computer:</b> open envision.kiramika.com there and sign in with Google as {account.email}. This room will be in your saved rooms.
        {account.syncing ? ' Saving…' : ''}
      </p>
    );
  }
  return (
    <div className="continue-pc">
      <p className="note small">
        <b>Want to finish on a bigger screen?</b> Sign in with Google here and on your computer, and this room will be on both.
      </p>
      {err && <p className="error">{err}</p>}
      <button
        className="btn small"
        disabled={!ready || going}
        onClick={async () => {
          setErr(null);
          setGoing(true);
          try {
            sessionStorage.setItem(REOPEN_KEY, roomId);
            await signInWithGoogle();
          } catch {
            sessionStorage.removeItem(REOPEN_KEY);
            setErr('Google sign-in is not available right now. Please try again later.');
            setGoing(false);
          }
        }}
      >
        {going ? 'Opening Google…' : ready ? 'Sign in with Google' : 'Saving your room…'}
      </button>
    </div>
  );
}
