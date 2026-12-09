import { useState } from 'react';
import { ROOM_TYPES, SAMPLE_ROOMS, sampleUrl, type RoomType, type SampleRoom } from '../lib/sampleRooms';

/** "No photo handy?" Pick a drawn room that is already measured and go straight to placing pieces. */
export function SampleRooms({ onPick }: { onPick: (r: SampleRoom) => void }) {
  const [type, setType] = useState<RoomType>('living');
  const [busy, setBusy] = useState<string | null>(null);
  const views = SAMPLE_ROOMS.filter((r) => r.type === type);

  return (
    <section className="card sample-rooms">
      <h2>Or try a sample room</h2>
      <p className="note small">No photo handy? Start with one of ours. It's already measured, so you can go straight to placing pieces.</p>
      <div className="seg" role="tablist" aria-label="Room">
        {ROOM_TYPES.map((t) => (
          <button key={t.id} role="tab" aria-selected={type === t.id} className={type === t.id ? 'on' : ''} onClick={() => setType(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <ul>
        {views.map((r) => (
          <li key={r.id}>
            <button
              className="sample-open"
              disabled={!!busy}
              onClick={async () => {
                setBusy(r.id);
                try {
                  await onPick(r);
                } finally {
                  setBusy(null);
                }
              }}
            >
              <img src={sampleUrl(r)} alt="" width={300} height={200} />
              <span>{busy === r.id ? 'Opening…' : r.view}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
