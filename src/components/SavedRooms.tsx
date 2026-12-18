import { useEffect, useState } from 'react';
import type { MyRequest } from '../lib/api';
import { deleteRoom, listRooms, renameRoom, ROOMS_EVENT, type RoomsChange, type RoomSummary } from '../lib/rooms';

function Thumb({ blob }: { blob: Blob }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return src ? <img src={src} alt="" /> : null;
}

const when = (t: number | string) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

interface Props {
  onOpen: (id: string) => void;
  /** Requests that came back with a room Kiramika arranged. */
  curated?: MyRequest[];
  onOpenCurated?: (r: MyRequest) => void;
  /** Signed in, so rooms are also kept with the customer's account. */
  signedIn?: boolean;
}

export function SavedRooms({ onOpen, curated = [], onOpenCurated, signedIn }: Props) {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    listRooms().then(setRooms);
    // Rooms brought down from the customer's account.
    const onChange = (e: Event) => {
      if (!(e as CustomEvent<RoomsChange>).detail?.local) listRooms().then(setRooms);
    };
    window.addEventListener(ROOMS_EVENT, onChange);
    return () => window.removeEventListener(ROOMS_EVENT, onChange);
  }, []);
  // A curated room the customer already opened is saved on this device under its own id.
  const fresh = curated.filter((r) => r.curated && !rooms.some((x) => x.id === `curated-${r.curated!.id}`));
  if (!rooms.length && !fresh.length) return null;

  const saveName = async () => {
    if (!editing) return;
    const n = editing.name.trim().slice(0, 80);
    if (n) {
      await renameRoom(editing.id, n);
      setRooms((l) => l.map((x) => (x.id === editing.id ? { ...x, name: n } : x)));
    }
    setEditing(null);
  };

  return (
    <section className="card saved-rooms">
      <h2>Your saved rooms</h2>
      <p className="note small">
        {signedIn ? 'Saved to your account and this device.' : 'Saved on this device.'} Pick one to keep going where you left off.
      </p>
      <ul>
        {fresh.map((r) => (
          <li key={r.id} className="curated">
            <button className="room-open" onClick={() => onOpenCurated?.(r)}>
              {r.curated!.pictureUrl ? <img src={r.curated!.pictureUrl} alt="" /> : <span className="thumb-blank" />}
              <span>
                <b>{r.curated!.name}</b>
                <small>
                  <span className="badge">From Kiramika</span> {when(r.curated!.sentAt)}
                  {r.roomName ? ` · ${r.roomName}` : ''}
                </small>
              </span>
            </button>
          </li>
        ))}
        {rooms.map((r) => (
          <li key={r.id} className={r.id.startsWith('curated-') ? 'curated' : undefined}>
            {editing?.id === r.id ? (
              <form
                className="room-rename"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveName();
                }}
              >
                <input
                  autoFocus
                  aria-label="Room name"
                  maxLength={80}
                  value={editing.name}
                  onChange={(e) => setEditing({ id: r.id, name: e.target.value })}
                  onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                />
                <button className="btn small primary">Save</button>
              </form>
            ) : (
              <button className="room-open" onClick={() => onOpen(r.id)}>
                <Thumb blob={r.thumb} />
                <span>
                  <b>{r.name}</b>
                  <small>
                    {r.id.startsWith('curated-') && <span className="badge">From Kiramika</span>} {when(r.updatedAt)} ·{' '}
                    {r.pieces ? `${r.pieces} piece${r.pieces > 1 ? 's' : ''}` : 'no pieces yet'}
                  </small>
                </span>
              </button>
            )}
            <span className="room-actions">
              {editing?.id !== r.id && (
                <button className="link" aria-label={`Rename ${r.name}`} onClick={() => setEditing({ id: r.id, name: r.name })}>
                  Rename
                </button>
              )}
              <button
                className="link"
                aria-label={`Delete ${r.name}`}
                onClick={async () => {
                  if (!confirm('Delete this saved room?')) return;
                  await deleteRoom(r.id);
                  setRooms((l) => l.filter((x) => x.id !== r.id));
                }}
              >
                Delete
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
