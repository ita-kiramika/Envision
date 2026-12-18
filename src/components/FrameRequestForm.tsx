import { useState } from 'react';
import { sendFrameRequest, type ConsultRoom, type FrameLine, type FrameRequest } from '../lib/api';
import { track } from '../lib/track';
import type { Product } from '../lib/types';

/** NYC delivery for framed pieces (Ita, Dec 18). Pickup in Brooklyn is free; no shipping yet. */
export const FRAME_DELIVERY_FEE = 75;
export const FRAME_LEAD_TIME = 'Framing takes 3 to 4 weeks once the framer has the piece.';

interface Props {
  /** The pieces that have a frame picked, with their listed prices. */
  pieces: (Pick<Product, 'id' | 'name' | 'artist' | 'url' | 'price'> & { priceNum: number | null })[];
  frames: FrameLine[];
  getImage: () => Promise<Blob | null>;
  getRoom: () => Promise<ConsultRoom | null>;
  onConsult: () => void;
  onClose: () => void;
}

const money = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/**
 * Checkout without a consult: asks for the framed pieces. It only sends Kiramika the request:
 * nothing is charged, and a separate payment form follows (Ita, Dec 18).
 */
export function FrameRequestForm({ pieces, frames, getImage, getRoom, onConsult, onClose }: Props) {
  const [f, setF] = useState({ name: '', email: '', phone: '', delivery: 'pickup' as FrameRequest['delivery'], address: '', message: '', website: '' });
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const fee = f.delivery === 'delivery' ? FRAME_DELIVERY_FEE : 0;
  const known = pieces.every((p) => p.priceNum != null);
  const total = known ? pieces.reduce((s, p) => s + (p.priceNum ?? 0), 0) + frames.reduce((s, x) => s + x.price, 0) + fee : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setState('sending');
    try {
      const [image, room] = await Promise.all([getImage(), getRoom().catch(() => null)]);
      await sendFrameRequest(
        { ...f, pieces: pieces.map(({ id, name, artist, url }) => ({ id, name, artist, url })), frames, estimatedTotal: total },
        image,
        room,
      );
      setState('sent');
      track('frame_request_sent', null, { frames: frames.length, delivery: f.delivery });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Could not send.');
      setState('idle');
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="frame-req-title">
      <div className="modal-card">
        {state === 'sent' ? (
          <>
            <h2 id="frame-req-title">Request sent</h2>
            <p>Thank you. Kiramika will confirm the details with you by email and send a separate payment form. Nothing has been charged.</p>
            <p className="note small">You can see where it stands under Your requests on the Envision start page.</p>
            <button className="btn primary" onClick={onClose}>
              Back to my space
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            <h2 id="frame-req-title">Request frame purchase</h2>
            <p className="note">Here's your framed piece and its cost. Send this and we'll confirm everything with you.</p>
            <ul className="frame-req-lines">
              {pieces.map((p) => (
                <li key={p.id}>
                  <span>
                    {p.name} <small>by {p.artist}</small>
                  </span>
                  <span className="price">{p.price ?? ''}</span>
                </li>
              ))}
              {frames.map((x, i) => (
                <li key={i}>
                  <span>{x.label}</span>
                  <span className="price">{money(x.price)}</span>
                </li>
              ))}
              <li>
                <span>{f.delivery === 'delivery' ? 'Delivery in the 5 NYC boroughs' : 'Pickup in Brooklyn'}</span>
                <span className="price">{fee ? money(fee) : 'Free'}</span>
              </li>
            </ul>

            <fieldset className="choice">
              <legend>How would you like to get it?</legend>
              <label>
                <input type="radio" name="delivery" checked={f.delivery === 'delivery'} onChange={() => set('delivery', 'delivery')} />
                Delivery within the 5 NYC boroughs, {money(FRAME_DELIVERY_FEE)}
              </label>
              <label>
                <input type="radio" name="delivery" checked={f.delivery === 'pickup'} onChange={() => set('delivery', 'pickup')} />
                Pickup in Brooklyn, free
              </label>
            </fieldset>
            <p className="note small">
              Shipping isn't offered yet. The artist ships your piece straight to the framer, and framing takes 3 to 4 weeks once the framer has it.
            </p>

            <div className="grid2">
              <label className="field">
                <span>Name</span>
                <input required autoComplete="name" value={f.name} onChange={(e) => set('name', e.target.value)} />
              </label>
              <label className="field">
                <span>Email</span>
                <input required type="email" autoComplete="email" value={f.email} onChange={(e) => set('email', e.target.value)} />
              </label>
              <label className="field">
                <span>Phone (optional)</span>
                <input type="tel" autoComplete="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} />
              </label>
              {f.delivery === 'delivery' && (
                <label className="field">
                  <span>Delivery address</span>
                  <input required autoComplete="street-address" value={f.address} onChange={(e) => set('address', e.target.value)} />
                </label>
              )}
            </div>
            <label className="field">
              <span>Anything else we should know? (optional)</span>
              <textarea rows={2} value={f.message} placeholder="For example: I've already bought the piece" onChange={(e) => set('message', e.target.value)} />
            </label>
            <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => set('website', e.target.value)} />

            {total != null && (
              <p className="total">
                Estimated total: <b>{money(total)}</b>
              </p>
            )}
            <p className="note small">Nothing is charged now: we'll send you a separate payment form.</p>
            <p className="note small">
              How we use what you send: <a href="/privacy/" target="_blank" rel="noopener">privacy policy</a>.
            </p>
            {err && <p className="error">{err}</p>}
            <div className="row wrapgap">
              <button className="btn primary" disabled={state === 'sending'}>
                {state === 'sending' ? 'Sending…' : 'Send request'}
              </button>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
            </div>
            <p className="note small">
              Prefer to talk it through?{' '}
              <button type="button" className="link tight" onClick={onConsult}>
                Request a live consult
              </button>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
