import { useEffect, useMemo, useState } from 'react';
import { EnvisionMark } from '../components/KiramikaMark';
import { createClient, type Session } from '@supabase/supabase-js';
import { FilterSettings } from './FilterSettings';
import { Products } from './Products';
import { Lightbox, useLightbox } from './Lightbox';

const db = createClient(import.meta.env.VITE_SUPABASE_URL as string, import.meta.env.VITE_SUPABASE_ANON_KEY as string, {
  auth: { persistSession: true, detectSessionInUrl: true, storageKey: 'kiramika-envision-admin' },
});

interface Day { day: string; visitors: number; sessions: number }
interface Piece { id: string; name: string; artist: string | null; placed: number; details: number; shop: number }
interface Consult {
  id: string; created_at: string; name: string; email: string; phone: string | null; contact_method: string;
  preferred_times: string | null; message: string | null; edit_requests: string | null;
  pieces: { id: string; name: string; artist: string; url: string }[]; image_path: string | null; status: string;
  kind?: 'consult' | 'frame'; room_path?: string | null; room_name?: string | null;
  frames?: { label: string; price: number }[]; delivery?: 'delivery' | 'pickup' | null; address?: string | null;
  estimated_total?: number | string | null; curated?: 'draft' | 'sent' | null;
}
interface Stats {
  visitors: number; sessions: number; daily: Day[];
  funnel: Record<'visited' | 'photo' | 'measured' | 'placed' | 'shop' | 'consult', number>;
  counts: Record<string, number>; pieces: Piece[]; sources: { source: string; sessions: number }[];
  devices: Record<string, number>; consults: Consult[];
}

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
];
const STEP_NAMES: Record<string, string> = { photo: 'Adding a photo', touchup: 'Cleaning up the photo', scale: 'Measuring', place: 'Choosing pieces' };
type LivePerson = { key: string; step: string; pieces: number; device: string; since: number };

/** Who has the planner open right now (Supabase Realtime presence; nothing stored). */
function LiveNow() {
  const [people, setPeople] = useState<LivePerson[] | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const ch = db.channel('envision-live');
    ch.on('presence', { event: 'sync' }, () => {
      const st = ch.presenceState<Omit<LivePerson, 'key'>>();
      setPeople(Object.entries(st).map(([key, metas]) => ({ key, ...metas[metas.length - 1] })));
    }).subscribe();
    const t = setInterval(() => tick((n) => n + 1), 30000);
    return () => {
      clearInterval(t);
      db.removeChannel(ch);
    };
  }, []);
  const mins = (since: number) => Math.max(1, Math.round((Date.now() - since) / 60000));
  return (
    <section className="card live">
      <h2>
        <span className={`pulse${people?.length ? ' on' : ''}`} aria-hidden="true" /> On the planner now
      </h2>
      {people == null ? (
        <p className="note">Connecting…</p>
      ) : people.length === 0 ? (
        <p className="note">No one right now.</p>
      ) : (
        <>
          <p className="live-count">
            <b>{people.length}</b> {people.length === 1 ? 'person' : 'people'}
          </p>
          <ul className="live-list">
            {people
              .sort((a, b) => a.since - b.since)
              .map((p) => (
                <li key={p.key}>
                  <span>{STEP_NAMES[p.step] ?? p.step}</span>
                  <small>
                    {p.pieces ? `${p.pieces} piece${p.pieces > 1 ? 's' : ''} placed · ` : ''}
                    {p.device} · {mins(p.since)} min
                  </small>
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}

const STATUSES = ['new', 'contacted', 'scheduled', 'done', 'spam'];
const fmt = (n: number) => n.toLocaleString();
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');

function SignIn() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState('');
  return (
    <div className="card signin">
      <h2>Admin sign in</h2>
      {state === 'sent' ? (
        <p>Check {email} for a sign-in link. It works once, on this device.</p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr('');
            setState('sending');
            const { error } = await db.auth.signInWithOtp({
              email: email.trim(),
              options: { emailRedirectTo: `${location.origin}${location.pathname}`, shouldCreateUser: true },
            });
            if (error) {
              setErr(error.message);
              setState('idle');
            } else setState('sent');
          }}
        >
          <label className="field">
            <span>Email</span>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button className="btn primary" disabled={state === 'sending'}>
            Email me a sign-in link
          </button>
          {err && <p className="error">{err}</p>}
        </form>
      )}
    </div>
  );
}

/** Daily visitors as bars: one series, one hue, hover shows the day. */
function DailyBars({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!days.length) return <p className="note">No visits in this range yet.</p>;
  const max = Math.max(...days.map((d) => d.visitors), 1);
  const W = 720, H = 180, pad = 24, bw = (W - pad) / days.length;
  const h = hover != null ? days[hover] : null;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label="Visitors per day" onMouseLeave={() => setHover(null)}>
        <line x1={pad} x2={W} y1={H} y2={H} className="axis" />
        <text x={0} y={10} className="tick">{max}</text>
        <text x={0} y={H} className="tick">0</text>
        {days.map((d, i) => {
          const bh = Math.max(2, (d.visitors / max) * (H - 16));
          const x = pad + i * bw;
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)}>
              <rect x={x} y={0} width={bw} height={H} fill="transparent" />
              <rect x={x + Math.max(1, bw * 0.12)} y={H - bh} width={Math.max(2, bw * 0.76)} height={bh} rx={Math.min(4, bw / 3)} className={`bar${hover === i ? ' on' : ''}`} />
            </g>
          );
        })}
        <text x={pad} y={H + 16} className="tick">{days[0].day.slice(5)}</text>
        <text x={W} y={H + 16} className="tick" textAnchor="end">{days[days.length - 1].day.slice(5)}</text>
      </svg>
      <p className="chart-tip" aria-live="polite">
        {h ? `${h.day}: ${fmt(h.visitors)} visitor${h.visitors === 1 ? '' : 's'}, ${fmt(h.sessions)} visit${h.sessions === 1 ? '' : 's'}` : 'Hover a bar for the day.'}
      </p>
    </div>
  );
}

function Funnel({ f }: { f: Stats['funnel'] }) {
  const steps: [string, number][] = [
    ['Opened the planner', f.visited],
    ['Added a photo', f.photo],
    ['Measured', f.measured],
    ['Placed a piece', f.placed],
    ['Clicked Shop', f.shop],
    ['Sent a consult request', f.consult],
  ];
  const top = Math.max(f.visited, 1);
  return (
    <ul className="funnel">
      {steps.map(([label, n], i) => (
        <li key={label}>
          <span className="f-label">{label}</span>
          <span className="f-track">
            <span className="f-bar" style={{ width: `${Math.max(0.5, (n / top) * 100)}%` }} />
          </span>
          <span className="f-num">
            {fmt(n)}
            {i > 0 && <small> {pct(n, steps[i - 1][1])} of previous</small>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ConsultCard({ c, onStatus }: { c: Consult; onStatus: (s: string) => void }) {
  const [img, setImg] = useState<string | null>(null);
  useEffect(() => {
    if (!c.image_path) return;
    db.storage.from('consult-images').createSignedUrl(c.image_path, 3600).then(({ data }) => setImg(data?.signedUrl ?? null));
  }, [c.image_path]);
  return (
    <li className="consult">
      {img ? (
        <a href={img} target="_blank" rel="noopener">
          <img src={img} alt={`Photo from ${c.name}`} />
        </a>
      ) : (
        <div className="noimg">No photo</div>
      )}
      <div>
        <div className="row between">
          <b>
            {c.kind === 'frame' && <span className="tag">Frame purchase</span>} {c.name}
          </b>
          <select value={c.status} onChange={(e) => onStatus(e.target.value)} aria-label="Status">
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <small className="note">
          {new Date(c.created_at).toLocaleString()} · {c.contact_method}
        </small>
        <p>
          <a href={`mailto:${c.email}`}>{c.email}</a>
          {c.phone ? ` · ${c.phone}` : ''}
        </p>
        {c.preferred_times && <p><b>Times:</b> {c.preferred_times}</p>}
        {c.pieces.length > 0 && (
          <p>
            <b>Pieces:</b>{' '}
            {c.pieces.map((p, i) => (
              <span key={p.id}>
                {i > 0 && ', '}
                <a href={p.url} target="_blank" rel="noopener">{p.name}</a>
              </span>
            ))}
          </p>
        )}
        {!!c.frames?.length && (
          <p>
            <b>Frames:</b> {c.frames.map((f) => `${f.label} ($${f.price})`).join('; ')}
          </p>
        )}
        {c.kind === 'frame' && (
          <p>
            <b>{c.delivery === 'delivery' ? 'Delivery ($75):' : 'Pickup in Brooklyn'}</b> {c.delivery === 'delivery' ? c.address ?? '' : ''}
            {c.estimated_total != null && <> · <b>Estimated total:</b> ${Number(c.estimated_total).toLocaleString()}</>}
            <br />
            <small className="note">Send them a separate payment form. Nothing was charged.</small>
          </p>
        )}
        {c.room_path && (
          <p>
            <a className="btn small" href={`/?consult=${c.id}`} target="_blank" rel="noopener">
              Arrange on their photo
            </a>{' '}
            <small className="note">
              {c.room_name ? `${c.room_name} · ` : ''}
              {c.curated === 'sent' ? 'Curated room sent' : c.curated === 'draft' ? 'Draft saved, not sent yet' : 'No curated room yet'}
            </small>
          </p>
        )}
        {c.edit_requests && <p className="pre"><b>Photo changes:</b> {c.edit_requests}</p>}
        {c.message && <p className="pre"><b>Message:</b> {c.message}</p>}
      </div>
    </li>
  );
}

export function Admin() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'usage' | 'consults' | 'products' | 'filters'>('usage');
  const zoom = useLightbox();
  const [toLook, setToLook] = useState(0);

  useEffect(() => {
    db.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = db.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    setErr('');
    const since = new Date(Date.now() - days * 864e5).toISOString();
    db.rpc('admin_stats', { since }).then(({ data, error }) => {
      if (error) setErr(error.message.includes('not allowed') ? `${session.user.email} isn't on the admin list.` : error.message);
      else setStats(data as Stats);
    });
  }, [session, days]);

  const devices = useMemo(() => {
    const d = stats?.devices ?? {};
    const total = Object.values(d).reduce((a, b) => a + b, 0);
    return Object.entries(d).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v, total)}`).join(' · ');
  }, [stats]);

  const setStatus = async (id: string, status: string) => {
    const { error } = await db.from('consult_requests').update({ status }).eq('id', id);
    if (!error) setStats((s) => s && { ...s, consults: s.consults.map((c) => (c.id === id ? { ...c, status } : c)) });
  };

  return (
    <div className="app admin">
      <header className="top">
        <a className="brand" href="../">
          <EnvisionMark />
          <span className="env-word">
            ENVISION
            <small>Admin</small>
          </span>
        </a>
        {session && (
          <nav className="top-links">
            <span className="note small">{session.user.email}</span>
            <button className="link" onClick={() => db.auth.signOut()}>Sign out</button>
          </nav>
        )}
      </header>
      <div className="intro">
        <h1>Envision admin</h1>
      </div>

      {!ready ? null : !session ? (
        <SignIn />
      ) : err ? (
        <p className="error">{err}</p>
      ) : !stats ? (
        <p className="note">Loading…</p>
      ) : (
        <>
          <div className="row between wrapgap toolbar">
            <div className="seg2 tabs" role="group" aria-label="View">
              <button aria-pressed={tab === 'usage'} onClick={() => setTab('usage')}>Usage</button>
              <button aria-pressed={tab === 'consults'} onClick={() => setTab('consults')}>
                Consult requests ({stats.consults.length})
              </button>
              <button aria-pressed={tab === 'products'} onClick={() => setTab('products')}>
                Products{toLook ? ` (${toLook} to look at)` : ''}
              </button>
              <button aria-pressed={tab === 'filters'} onClick={() => setTab('filters')}>
                Filters
              </button>
            </div>
            <div className="seg3 range" role="group" aria-label="Date range">
              {RANGES.map((r) => (
                <button key={r.days} aria-pressed={days === r.days} onClick={() => setDays(r.days)}>
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {tab === 'usage' ? (
            <>
              <LiveNow />
              <div className="tiles">
                <div className="tile"><span>Visitors</span><b>{fmt(stats.visitors)}</b></div>
                <div className="tile"><span>Visits</span><b>{fmt(stats.sessions)}</b></div>
                <div className="tile"><span>Pieces placed</span><b>{fmt(stats.counts.piece_added ?? 0)}</b></div>
                <div className="tile"><span>Shop clicks</span><b>{fmt(stats.counts.shop_clicked ?? 0)}</b></div>
                <div className="tile"><span>Pictures saved</span><b>{fmt(stats.counts.picture_saved ?? 0)}</b></div>
                <div className="tile"><span>Consult requests</span><b>{fmt(stats.counts.consult_sent ?? 0)}</b></div>
              </div>

              <section className="card">
                <h2>Visitors per day</h2>
                <DailyBars days={stats.daily} />
                {devices && <p className="note small">Devices: {devices}</p>}
              </section>

              <section className="card">
                <h2>How far people get</h2>
                <p className="note small">Visits that reached each step.</p>
                <Funnel f={stats.funnel} />
              </section>

              <div className="two">
                <section className="card">
                  <h2>Pieces</h2>
                  {stats.pieces.length ? (
                    <table className="tbl">
                      <thead><tr><th>Piece</th><th>Placed</th><th>Details</th><th>Shop</th></tr></thead>
                      <tbody>
                        {stats.pieces.map((p) => (
                          <tr key={p.id}>
                            <td><b>{p.name}</b>{p.artist && <small> {p.artist}</small>}</td>
                            <td>{p.placed}</td><td>{p.details}</td><td>{p.shop}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="note">No pieces placed yet.</p>
                  )}
                </section>
                <section className="card">
                  <h2>Where visits come from</h2>
                  {stats.sources.length ? (
                    <table className="tbl">
                      <thead><tr><th>Source</th><th>Visits</th></tr></thead>
                      <tbody>
                        {stats.sources.map((s) => (
                          <tr key={s.source}><td>{s.source}</td><td>{s.sessions}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="note">No visits yet.</p>
                  )}
                  <p className="note small">Tip: add ?utm_source=instagram (or newsletter, etc.) to links you share to see them here.</p>
                </section>
              </div>
            </>
          ) : tab === 'products' ? (
            <Products db={db} onCount={setToLook} />
          ) : tab === 'filters' ? (
            <FilterSettings db={db} />
          ) : stats.consults.length ? (
            <ul className="consults">
              {stats.consults.map((c) => (
                <ConsultCard key={c.id} c={c} onStatus={(s) => setStatus(c.id, s)} />
              ))}
            </ul>
          ) : (
            <p className="note">No consult requests in this range.</p>
          )}
        </>
      )}
      {zoom.src && <Lightbox src={zoom.src} onClose={zoom.close} />}
    </div>
  );
}
