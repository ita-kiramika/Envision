import { useState } from 'react';
import { sendConsult, type ConsultRequest, type ConsultRoom, type FrameLine } from '../lib/api';
import { track } from '../lib/track';
import type { Product } from '../lib/types';

interface Props {
  pieces: Product[];
  editRequests: string;
  getImage: () => Promise<Blob | null>;
  getRoom?: () => Promise<ConsultRoom | null>;
  frames?: FrameLine[];
  onClose: () => void;
}

export function ConsultForm({ pieces, editRequests, getImage, getRoom, frames = [], onClose }: Props) {
  const [f, setF] = useState<ConsultRequest>({
    name: '',
    email: '',
    phone: '',
    preferredTimes: '',
    contactMethod: 'video',
    message: '',
    editRequests,
    pieces: pieces.map(({ id, name, artist, url }) => ({ id, name, artist, url })),
    website: '',
  });
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof ConsultRequest>(k: K, v: ConsultRequest[K]) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setState('sending');
    try {
      const [image, room] = await Promise.all([getImage(), getRoom ? getRoom().catch(() => null) : null]);
      await sendConsult(f, image, room, frames);
      setState('sent');
      track('consult_sent', null, { pieces: pieces.length });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Could not send.');
      setState('idle');
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="consult-title">
      <div className="modal-card">
        {state === 'sent' ? (
          <>
            <h2 id="consult-title">Request sent</h2>
            <p>Thank you. Someone from Kiramika will email you within one business day to set up a time.</p>
            <p className="note small">You can see where it stands under Your requests on the Envision start page.</p>
            <button className="btn primary" onClick={onClose}>
              Back to my space
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            <h2 id="consult-title">Request a live consult</h2>
            <p className="note">
              Talk through placement, sizing and pieces with someone from Kiramika. We'll include your photo
              {pieces.length ? ` and the ${pieces.length === 1 ? 'piece' : `${pieces.length} pieces`} you placed` : ''}, so we can try arrangements on your photo and send you ideas as a room Curated by Kiramika.
            </p>
            {pieces.some((p) => p.name.includes('floating frame')) && (
              <p className="note small">
                Your frame choice is included:{' '}
                {pieces.filter((p) => p.name.includes('floating frame')).map((p) => p.name).join('; ')}.
              </p>
            )}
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
              <label className="field">
                <span>How would you like to meet?</span>
                <select value={f.contactMethod} onChange={(e) => set('contactMethod', e.target.value as ConsultRequest['contactMethod'])}>
                  <option value="video">Video call</option>
                  <option value="phone">Phone call</option>
                  <option value="in-person">In person (NYC)</option>
                </select>
              </label>
            </div>
            <label className="field">
              <span>Good days and times</span>
              <input value={f.preferredTimes} placeholder="For example: weekday evenings, Saturday morning" onChange={(e) => set('preferredTimes', e.target.value)} />
            </label>
            <label className="field">
              <span>Photo edits you'd like (optional)</span>
              <textarea rows={2} value={f.editRequests} onChange={(e) => set('editRequests', e.target.value)} />
            </label>
            <label className="field">
              <span>Anything else we should know?</span>
              <textarea rows={3} value={f.message} onChange={(e) => set('message', e.target.value)} />
            </label>
            {/* honeypot, hidden from people */}
            <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => set('website', e.target.value)} />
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
          </form>
        )}
      </div>
    </div>
  );
}
