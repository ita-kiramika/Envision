import { useState } from 'react';
import { signInWithGoogle, signOut, type Account } from '../lib/account';

function GoogleMark() {
  return (
    <svg className="g-mark" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
      <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/** Optional sign-in so saved rooms and requests follow the customer to other devices. */
export function AccountCard({ account }: { account: Account }) {
  const [err, setErr] = useState<string | null>(null);
  const [going, setGoing] = useState(false);
  if (!account.ready) return null;
  const shown = err ?? account.error;

  if (account.email) {
    return (
      <section className="card account-card">
        <p className="note">
          Signed in as <b>{account.email}</b>. Your saved rooms and requests are kept on every device where you sign in.
          {account.syncing ? ' Saving…' : ''}
        </p>
        <button className="link" onClick={() => signOut().catch(() => undefined)}>
          Sign out
        </button>
      </section>
    );
  }
  return (
    <section className="card account-card">
      <div>
        <p className="note">
          <b>Keep your rooms on all your devices.</b> Sign in to see your saved rooms and requests on your phone and computer.
        </p>
        <p className="note small">
          We only get your name and email from Google. <a href="/privacy/" target="_blank" rel="noopener">Privacy policy</a>
        </p>
        {shown && <p className="error">{shown}</p>}
      </div>
      <button
        className="btn g-btn"
        disabled={going}
        onClick={async () => {
          setErr(null);
          setGoing(true);
          try {
            await signInWithGoogle();
          } catch {
            setErr('Google sign-in is not available right now. Please try again later.');
            setGoing(false);
          }
        }}
      >
        <GoogleMark /> {going ? 'Opening Google…' : 'Sign in with Google'}
      </button>
    </section>
  );
}
