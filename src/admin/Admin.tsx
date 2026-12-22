import { useEffect, useMemo, useState } from 'react';
import { EnvisionMark } from '../components/KiramikaMark';
import { createClient, type Session } from '@supabase/supabase-js';
import { FloatFrames } from './FloatFrames';
import { FilterSettings } from './FilterSettings';
import { SizeReview } from './SizeReview';
import { FixPicture, type FixRow } from './FixPicture';
import { PieceTypes } from './PieceTypes';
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

interface PieceRow extends FixRow { artist: string; kind: string; product_url: string; cutout_review: 'good' | 'bad' | null; active: boolean }

const asciiKey = (id: string) => id.normalize('NFKD').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80) || 'piece';

/** Piece images: see which pieces have no usable image, upload your own, or retry the automatic one. */
function PieceImages() {
  const [rows, setRows] = useState<PieceRow[] | null>(null);
  const [show, setShow] = useState<'needs' | 'unchecked' | 'bad' | 'good' | 'all' | 'hidden'>('unchecked');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [fixing, setFixing] = useState<string | null>(null);

  const load = () =>
    db
      .from('products')
      .select('id,name,artist,kind,cutout_url,cutout_prev_url,cutout_status,product_url,image_url,gallery,cutout_photo,cutout_boxes,cutout_review,active')
      .eq('available', true)
      .order('artist')
      .order('name')
      .then(({ data }) => setRows((data as PieceRow[]) ?? []));
  useEffect(() => {
    load();
  }, []);

  const upload = async (p: PieceRow, f: File) => {
    setMsg('');
    if (f.size > 5 * 1024 * 1024) return setMsg('That file is over 5 MB. Please use a smaller one.');
    const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : f.type === 'image/jpeg' ? 'jpg' : null;
    if (!ext) return setMsg('Please use a PNG, WEBP or JPG file.');
    setBusy(p.id);
    const path = `manual/${asciiKey(p.id)}-${Date.now()}.${ext}`;
    const up = await db.storage.from('product-cutouts').upload(path, f, { contentType: f.type });
    if (up.error) {
      setBusy(null);
      return setMsg(`Upload failed: ${up.error.message}`);
    }
    const url = db.storage.from('product-cutouts').getPublicUrl(path).data.publicUrl;
    let aspect: number | null = null;
    try {
      const bmp = await createImageBitmap(f);
      aspect = bmp.width / bmp.height;
      bmp.close();
    } catch {
      /* the hourly sync fills it in */
    }
    const { error } = await db.from('products').update({ cutout_url: url, cutout_status: 'manual', cutout_aspect: aspect }).eq('id', p.id);
    setBusy(null);
    if (error) return setMsg(`Saved the file but couldn't update the piece: ${error.message}`);
    setMsg(`${p.name} updated. It's live in the planner now.`);
    load();
  };

  /** Good or Needs work; pressing the same one again clears it. Saved right away. */
  const review = async (p: PieceRow, v: 'good' | 'bad') => {
    const next = p.cutout_review === v ? null : v;
    setRows((l) => l && l.map((x) => (x.id === p.id ? { ...x, cutout_review: next } : x)));
    const { error } = await db.from('products').update({ cutout_review: next, cutout_reviewed_at: next ? new Date().toISOString() : null }).eq('id', p.id);
    if (error) {
      setMsg(`Couldn't save that: ${error.message}`);
      load();
    }
  };

  /** Hide a piece from the planner (customers stop seeing it at once), or show it again. */
  const setActive = async (p: PieceRow, active: boolean) => {
    setRows((l) => l && l.map((x) => (x.id === p.id ? { ...x, active } : x)));
    const { error } = await db.from('products').update({ active }).eq('id', p.id);
    if (error) {
      setMsg(`Couldn't save that: ${error.message}`);
      return load();
    }
    setMsg(active ? `${p.name} is back in the planner.` : `${p.name} is hidden from the planner. Find it under Hidden to show it again.`);
  };

  const retry = async (p: PieceRow) => {
    await db.from('products').update({ cutout_status: 'pending' }).eq('id', p.id);
    setMsg(`${p.name} is queued for the automatic image again.`);
    load();
  };

  if (!rows) return <p className="note">Loading…</p>;
  const needle = q.trim().toLowerCase();
  const live = rows.filter((r) => r.active);
  const hidden = rows.filter((r) => !r.active);
  const shown = (show === 'hidden' ? hidden : live)
    .filter((r) =>
      show === 'all' || show === 'hidden'
        ? true
        : show === 'needs'
          ? r.cutout_status === 'failed' || !r.cutout_url
          : show === 'unchecked'
            ? !!r.cutout_url && !r.cutout_review
            : r.cutout_review === show,
    )
    .filter((r) => !needle || `${r.name} ${r.artist}`.toLowerCase().includes(needle));
  const counts = {
    failed: live.filter((r) => r.cutout_status === 'failed').length,
    pending: live.filter((r) => r.cutout_status === 'pending').length,
    manual: live.filter((r) => r.cutout_status === 'manual').length,
    unchecked: live.filter((r) => r.cutout_url && !r.cutout_review).length,
    bad: live.filter((r) => r.cutout_review === 'bad').length,
    good: live.filter((r) => r.cutout_review === 'good').length,
    hidden: hidden.length,
  };

  return (
    <section className="card">
      <h2>Piece images</h2>
      <p className="note">
        {counts.failed} failed · {counts.pending} still being made · {counts.manual} uploaded by you. For tabletop pieces, upload a PNG with a see-through background, cropped
        close. For wall art, a straight-on photo of just the piece is enough.
      </p>
      <p className="note">
        Check each cutout: click a picture to see it large, then mark it <b>Good</b> or <b>Needs work</b>. {counts.good} good · {counts.bad} need work ·{' '}
        {counts.unchecked} not checked yet. A new cutout starts unchecked again.
      </p>
      <p className="note">
        <b>Hide</b> takes a piece out of the planner right away, for customers too, until you press <b>Show in planner</b> under Hidden. The store sync never turns a hidden
        piece back on.
      </p>
      <div className="row wrapgap toolbar">
        <div className="seg2 seg-review" role="group" aria-label="Show">
          <button aria-pressed={show === 'unchecked'} onClick={() => setShow('unchecked')}>Not checked ({counts.unchecked})</button>
          <button aria-pressed={show === 'bad'} onClick={() => setShow('bad')}>Needs work ({counts.bad})</button>
          <button aria-pressed={show === 'good'} onClick={() => setShow('good')}>Good ({counts.good})</button>
          <button aria-pressed={show === 'needs'} onClick={() => setShow('needs')}>No image</button>
          <button aria-pressed={show === 'all'} onClick={() => setShow('all')}>All</button>
          <button aria-pressed={show === 'hidden'} onClick={() => setShow('hidden')}>Hidden ({counts.hidden})</button>
        </div>
        <input className="search" type="search" placeholder="Search pieces or artists" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {msg && <p className="note ok">{msg}</p>}
      {shown.length === 0 ? (
        <p className="note">
          {show === 'hidden' ? 'No pieces are hidden. Use Hide on any piece to take it out of the planner until it is ready.' : show === 'unchecked' ? 'Every cutout has been checked.' : show === 'bad' ? 'Nothing marked Needs work.' : show === 'good' ? 'Nothing marked Good yet.' : 'Nothing here. Every piece has an image.'}
        </p>
      ) : (
        <ul className="piece-rows">
          {shown.map((p) => (
            <li key={p.id}>
              <div className="thumb">{p.cutout_url ? <img src={/^(https?:)?\//.test(p.cutout_url) ? p.cutout_url : `../${p.cutout_url}`} alt="" /> : <span>No image</span>}</div>
              <div>
                <b>{p.name}</b>
                <small>
                  {p.artist} · {p.kind === 'wall' ? 'Wall' : 'Tabletop'} ·{' '}
                  <span className={`st st-${p.cutout_status}`}>
                    {{ failed: 'failed', pending: 'being made', ready: 'automatic', manual: 'uploaded by you' }[p.cutout_status] ?? p.cutout_status}
                  </span>{' '}
                  · <a href={p.product_url} target="_blank" rel="noopener">listing</a>
                </small>
              </div>
              <div className="row wrapgap">
                {p.cutout_url && (
                  <span className="review-pick" role="group" aria-label={`Cutout of ${p.name}`}>
                    <button className="good" aria-pressed={p.cutout_review === 'good'} onClick={() => review(p, 'good')}>
                      Good
                    </button>
                    <button className="bad" aria-pressed={p.cutout_review === 'bad'} onClick={() => review(p, 'bad')}>
                      Needs work
                    </button>
                  </span>
                )}
                <label className={`btn small primary${busy === p.id ? ' disabled' : ''}`}>
                  {busy === p.id ? 'Uploading…' : 'Upload image'}
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    hidden
                    disabled={busy === p.id}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) upload(p, f);
                    }}
                  />
                </label>
                <button className="btn small" aria-expanded={fixing === p.id} onClick={() => setFixing(fixing === p.id ? null : p.id)}>
                  {fixing === p.id ? 'Close' : 'Fix picture'}
                </button>
                <button className={`btn small${p.active ? '' : ' primary'}`} onClick={() => setActive(p, !p.active)} title={p.active ? 'Take this piece out of the planner until it is ready' : 'Put this piece back in the planner'}>
                  {p.active ? 'Hide' : 'Show in planner'}
                </button>
                {p.cutout_status !== 'pending' && (
                  <button className="link" onClick={() => retry(p)}>
                    Retry automatic
                  </button>
                )}
              </div>
              {fixing === p.id && (
                <FixPicture
                  db={db}
                  row={p}
                  onDone={(m) => {
                    setFixing(null);
                    setMsg(m);
                    load();
                  }}
                />
              )}
            </li>
          ))}
        </ul>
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
  const [tab, setTab] = useState<'usage' | 'consults' | 'pieces' | 'sizes' | 'frames' | 'filters'>('usage');
  const zoom = useLightbox();
  const [typeWaiting, setTypeWaiting] = useState(0);

  useEffect(() => {
    if (!session) return;
    db.from('products').select('id', { count: 'exact', head: true })
      .eq('available', true).eq('active', true).eq('kind_status', 'guess')
      .then(({ count }) => setTypeWaiting(count ?? 0));
  }, [session]);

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
              <button aria-pressed={tab === 'pieces'} onClick={() => setTab('pieces')}>
                Piece images{typeWaiting ? ` (${typeWaiting} new)` : ''}
              </button>
              <button aria-pressed={tab === 'sizes'} onClick={() => setTab('sizes')}>
                Sizes
              </button>
              <button aria-pressed={tab === 'frames'} onClick={() => setTab('frames')}>
                Frames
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
          ) : tab === 'pieces' ? (
            <>
              <PieceTypes db={db} onCount={setTypeWaiting} />
              <PieceImages />
            </>
          ) : tab === 'sizes' ? (
            <>
              <SizeReview db={db} />
            </>
          ) : tab === 'frames' ? (
            <FloatFrames db={db} />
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
