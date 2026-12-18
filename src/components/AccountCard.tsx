import { useState } from 'react';
import { signOut, type Account } from '../lib/account';
import { GoogleButton } from './GoogleButton';

/** Optional sign-in so saved rooms and requests follow the customer to other devices. */
export function AccountCard({ account }: { account: Account }) {
  const [err, setErr] = useState<string | null>(null);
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
      <GoogleButton
        label="Sign in with Google"
        onError={(m) => {
          setErr(m);
        }}
      />
    </section>
  );
}
