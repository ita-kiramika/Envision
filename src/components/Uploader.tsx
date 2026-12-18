import { useState } from 'react';
import { readRoomPhoto } from '../lib/photo';
import type { RoomPhoto } from '../lib/types';
import { CameraCapture } from './CameraCapture';

/** Phones and tablets: the native camera app gives better photos than a live preview. */
const isTouchDevice = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

export function Uploader({ onPhoto }: { onPhoto: (r: RoomPhoto) => void }) {
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const touch = isTouchDevice();

  const take = async (f?: File | null) => {
    if (!f) return;
    setErr(null);
    setBusy(true);
    try {
      onPhoto(await readRoomPhoto(f));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not read that photo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`drop${over ? ' over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files?.[0]);
      }}
    >
      <h2>Add a photo of your space</h2>
      <p className="note">Stand back a few feet and shoot straight on, with the shelf or table fully in frame.</p>

      <div className="row wrapgap center">
        {touch ? (
          // Opens the phone's own camera app directly. Works inside the Wix embed too.
          <label className="btn primary">
            {busy ? 'Opening…' : 'Take a photo'}
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => take(e.target.files?.[0])} />
          </label>
        ) : (
          <button className="btn primary" disabled={busy} onClick={() => setCamera(true)}>
            Take a photo
          </button>
        )}
        <label className="btn">
          {busy ? 'Opening…' : touch ? 'Choose from library' : 'Choose a photo'}
          <input type="file" accept="image/*" hidden onChange={(e) => take(e.target.files?.[0])} />
        </label>
      </div>
      {!touch && <p className="note small">Or drag a photo here.</p>}
      <p className="note small cleanup-tip">
        Tip: to clear clutter from the photo first, use Clean Up in Apple's Photos app or Magic Eraser in Google Photos, then upload it here.
        Those are Apple's and Google's tools, not part of Envision, and need a recent phone or computer. Leave doors and windows in: they help size your pieces.
      </p>
      {err && <p className="error">{err}</p>}

      {camera && (
        <CameraCapture
          onCapture={(f) => {
            setCamera(false);
            take(f);
          }}
          onClose={() => setCamera(false)}
          onUnavailable={(reason) => {
            setCamera(false);
            setErr(reason);
          }}
        />
      )}
    </div>
  );
}
