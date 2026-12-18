import type { MyRequest } from '../lib/api';

const STATUS: Record<string, string> = {
  new: 'Received',
  contacted: 'In touch',
  scheduled: 'Scheduled',
  done: 'Done',
};

const when = (t: string) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Consults and frame purchase requests sent from this device, and where each stands. */
export function YourRequests({ requests, onOpenCurated }: { requests: MyRequest[]; onOpenCurated: (r: MyRequest) => void }) {
  if (!requests.length) return null;
  return (
    <section className="card your-requests">
      <h2>Your requests</h2>
      <p className="note small">Requests sent from this device.</p>
      <ul>
        {requests.map((r) => (
          <li key={r.id}>
            <span>
              <b>{r.kind === 'frame' ? 'Frame purchase' : 'Live consult'}</b>
              <small>
                {when(r.createdAt)}
                {r.roomName ? ` · ${r.roomName}` : ''}
                {r.pieces.length ? ` · ${r.pieces.length} piece${r.pieces.length > 1 ? 's' : ''}` : ''}
              </small>
              {r.curated && (
                <button className="link tight left" onClick={() => onOpenCurated(r)}>
                  Open {r.curated.name}
                </button>
              )}
            </span>
            <span className={`badge status-${r.status}`}>{STATUS[r.status] ?? 'Received'}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
