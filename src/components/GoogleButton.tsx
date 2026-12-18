import { useEffect, useRef, useState } from 'react';
import { GOOGLE_CLIENT_ID, signInWithGoogle, signInWithGoogleToken } from '../lib/account';

/**
 * Google's own "Sign in with Google" button. It signs in inside a Google popup on our page, so
 * customers see envision.kiramika.com in Google's sign-in screen (the redirect sign-in shows our
 * Supabase address instead). If Google's script can't load, or no client id is set, it falls back
 * to the redirect sign-in with our own button.
 */

interface GoogleId {
  initialize(o: { client_id: string; callback: (r: { credential?: string }) => void; nonce: string; ux_mode?: 'popup'; itp_support?: boolean; use_fedcm_for_button?: boolean }): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

let script: Promise<GoogleId> | null = null;
function loadGoogle(): Promise<GoogleId> {
  script ??= new Promise<GoogleId>((res, rej) => {
    const ready = () => (window.google?.accounts?.id ? res(window.google.accounts.id) : rej(new Error('gis')));
    if (window.google?.accounts?.id) return ready();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = ready;
    s.onerror = () => rej(new Error('gis'));
    document.head.appendChild(s);
  }).catch((e) => {
    script = null;
    throw e;
  });
  return script;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function newNonce() {
  const raw = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  const hashed = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)));
  return { raw, hashed };
}

export function GoogleMark() {
  return (
    <svg className="g-mark" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
      <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

interface Props {
  /** Shown on the fallback button. */
  label: string;
  small?: boolean;
  disabled?: boolean;
  /** Before the redirect sign-in leaves the page (the popup sign-in stays on it). */
  beforeRedirect?: () => void;
  onError: (msg: string) => void;
}

export function GoogleButton({ label, small, disabled, beforeRedirect, onError }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'loading' | 'google' | 'fallback'>(GOOGLE_CLIENT_ID ? 'loading' : 'fallback');
  const [going, setGoing] = useState(false);
  const errRef = useRef(onError);
  errRef.current = onError;

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || disabled) return;
    let live = true;
    (async () => {
      try {
        const [gid, nonce] = await Promise.all([loadGoogle(), newNonce()]);
        if (!live || !box.current) return;
        gid.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: nonce.hashed,
          ux_mode: 'popup',
          itp_support: true,
          use_fedcm_for_button: true,
          callback: (r) => {
            if (!r.credential) return errRef.current('Google sign-in did not finish. Please try again.');
            signInWithGoogleToken(r.credential, nonce.raw).catch(() =>
              errRef.current('Google sign-in did not finish. Please try again.'),
            );
          },
        });
        box.current.replaceChildren();
        gid.renderButton(box.current, {
          type: 'standard',
          theme: 'outline',
          size: small ? 'medium' : 'large',
          text: 'signin_with',
          shape: 'pill',
          logo_alignment: 'left',
        });
        setMode('google');
      } catch {
        if (live) setMode('fallback');
      }
    })();
    return () => {
      live = false;
    };
  }, [disabled, small]);

  if (mode === 'fallback' || disabled) {
    return (
      <button
        className={small ? 'btn small' : 'btn g-btn'}
        disabled={disabled || going}
        onClick={async () => {
          setGoing(true);
          try {
            beforeRedirect?.();
            await signInWithGoogle();
          } catch {
            onError('Google sign-in is not available right now. Please try again later.');
            setGoing(false);
          }
        }}
      >
        {!small && <GoogleMark />} {going ? 'Opening Google…' : label}
      </button>
    );
  }
  return <div ref={box} className="g-official" aria-busy={mode === 'loading'} />;
}
