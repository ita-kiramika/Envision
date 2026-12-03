import { useEffect, useState } from 'react';
import { deleteRoom, listRooms, type RoomSummary } from '../lib/rooms';

function Thumb({ blob }: { blob: Blob }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return src ? <img src={src} alt="" /> : null;
}

const when = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function SavedRooms({ onOpen }: { onOpen: (id: string) => void }) {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  useEffect(() => {
    listRooms().then(setRooms);
  }, []);
  if (!rooms.length) return null;

  return (
    <section className="card saved-rooms">
      <h2>Your saved rooms</h2>
      <p className="note small">Saved on this device. Pick one to keep going where you left off.</p>
      <ul>
        {rooms.map((r) => (
          <li key={r.id}>
            <button className="room-open" onClick={() => onOpen(r.id)}>
              <Thumb blob={r.thumb} />
              <span>
                <b>{r.name}</b>
                <small>
                  {when(r.updatedAt)} · {r.pieces ? `${r.pieces} piece${r.pieces > 1 ? 's' : ''}` : 'no pieces yet'}
                </small>
              </span>
            </button>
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
          </li>
        ))}
      </ul>
    </section>
  );
}
