import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { MY_REQUESTS_EVENT, mergeRequestRefs, myRequestRefs, type MyRequestRef } from './api';
import { changedAt, getRoom, putRoom, deleteRoom, roomTimes, ROOMS_EVENT, type RoomsChange, type SavedRoom } from './rooms';

/**
 * Optional Google sign-in for customers. Signed-in customers keep a copy of their saved rooms
 * (photo, thumbnail and placements) and their list of sent requests with their account, so these
 * follow them to every device where they sign in. Row-level security lets each customer see only
 * their own rows and their own folder of photos. Signing in never gives admin access: that still
 * needs an email on the admin list.
 */
const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const BUCKET = 'customer-rooms';
const SAFE_ID = /^[\w-]{1,80}$/;
const UPLOADABLE = ['image/jpeg', 'image/png', 'image/webp'];

let client: SupabaseClient | null = null;
function db(): SupabaseClient | null {
  if (!URL_ || !KEY) return null;
  client ??= createClient(URL_, KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'kiramika-envision-customer' },
  });
  return client;
}

export const accountAvailable = () => Boolean(URL_ && KEY);

export async function signInWithGoogle() {
  const c = db();
  if (!c) throw new Error('Sign-in is not available right now.');
  const { error } = await c.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin + window.location.pathname },
  });
  if (error) throw error;
}

/**
 * Google's web client id for the "Sign in with Google" button. It is public (Google shows it in
 * every sign-in), not a secret. If Google's script fails, the button falls back to the redirect sign-in.
 */
export const GOOGLE_CLIENT_ID = (
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '473651831204-li7kcje6iflpgamugsp6aif5248q2dmc.apps.googleusercontent.com'
).trim();

/** Finish a sign-in from Google's own button, which hands back an ID token instead of redirecting. */
export async function signInWithGoogleToken(token: string, nonce: string) {
  const c = db();
  if (!c) throw new Error('Sign-in is not available right now.');
  const { error } = await c.auth.signInWithIdToken({ provider: 'google', token, nonce });
  if (error) throw error;
}

export async function signOut() {
  await db()?.auth.signOut();
}

export interface Account {
  ready: boolean;
  email: string | null;
  name: string | null;
  syncing: boolean;
  /** A sign-in problem to show, such as Google turning the sign-in down. */
  error: string | null;
}

// ---- sync ----

interface RemoteData {
  width: number;
  height: number;
  updatedAt: number;
  cals: SavedRoom['cals'];
  placed: SavedRoom['placed'];
  prep?: SavedRoom['prep'];
  scene?: SavedRoom['scene'];
  guess?: SavedRoom['guess'];
  photoKey?: string;
}
interface RemoteRoom {
  id: string;
  name: string;
  data: RemoteData;
  updated_ms: number;
  deleted: boolean;
}

/** Changes when the photo changes, so placements can be saved without sending the photo again. */
export const photoKey = (b: Blob) => `${b.size}-${b.type}`;
const filePath = (uid: string, id: string, part: 'photo' | 'thumb') => `${uid}/${id}/${part}`;

async function uploadable(b: Blob): Promise<Blob> {
  if (UPLOADABLE.includes(b.type)) return b;
  const bmp = await createImageBitmap(b);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((x) => (x ? res(x) : rej(new Error('jpeg'))), 'image/jpeg', 0.9));
}

async function pushRoom(c: SupabaseClient, uid: string, id: string, remote?: RemoteRoom) {
  const r = await getRoom(id);
  if (!r) return;
  const key = photoKey(r.photo);
  if (!remote || remote.deleted || remote.data?.photoKey !== key) {
    for (const [part, blob] of [['photo', r.photo], ['thumb', r.thumb]] as const) {
      const b = await uploadable(blob);
      const up = await c.storage.from(BUCKET).upload(filePath(uid, id, part), b, { contentType: b.type, upsert: true });
      if (up.error) throw up.error;
    }
  }
  const data: RemoteData = {
    width: r.width,
    height: r.height,
    updatedAt: r.updatedAt,
    cals: r.cals,
    placed: r.placed,
    prep: r.prep,
    scene: r.scene,
    guess: r.guess,
    photoKey: key,
  };
  const { error } = await c
    .from('customer_rooms')
    .upsert({ user_id: uid, id, name: r.name.slice(0, 120), data, updated_ms: changedAt(r), deleted: false }, { onConflict: 'user_id,id' });
  if (error) throw error;
}

async function pullRoom(c: SupabaseClient, uid: string, row: RemoteRoom) {
  const [photo, thumb] = await Promise.all(
    (['photo', 'thumb'] as const).map(async (part) => {
      const d = await c.storage.from(BUCKET).download(filePath(uid, row.id, part));
      if (d.error || !d.data) throw d.error ?? new Error('download');
      return d.data;
    }),
  );
  const x = row.data;
  await putRoom({
    id: row.id,
    name: row.name,
    updatedAt: x.updatedAt ?? row.updated_ms,
    changedAt: row.updated_ms,
    photo,
    thumb,
    width: x.width,
    height: x.height,
    cals: x.cals ?? [],
    placed: x.placed ?? [],
    prep: x.prep,
    scene: x.scene,
    guess: x.guess,
  });
}

async function deleteRemote(c: SupabaseClient, uid: string, id: string) {
  const { error } = await c
    .from('customer_rooms')
    .upsert({ user_id: uid, id, name: '', data: {}, updated_ms: Date.now(), deleted: true }, { onConflict: 'user_id,id' });
  if (error) throw error;
  await c.storage.from(BUCKET).remove([filePath(uid, id, 'photo'), filePath(uid, id, 'thumb')]);
}

/** What to do with each room, given this device's copies and the account's. Exported for tests. */
export function plan(local: { id: string; changedAt: number }[], remote: Pick<RemoteRoom, 'id' | 'updated_ms' | 'deleted'>[]) {
  const push: string[] = [];
  const pull: string[] = [];
  const drop: string[] = [];
  const byId = new Map(remote.map((r) => [r.id, r]));
  for (const l of local) {
    if (!SAFE_ID.test(l.id)) continue;
    const r = byId.get(l.id);
    if (!r) push.push(l.id);
    else if (r.deleted) (r.updated_ms >= l.changedAt ? drop : push).push(l.id);
    else if (r.updated_ms > l.changedAt) pull.push(l.id);
    else if (r.updated_ms < l.changedAt) push.push(l.id);
  }
  const have = new Set(local.map((l) => l.id));
  for (const r of remote) if (!r.deleted && !have.has(r.id) && SAFE_ID.test(r.id)) pull.push(r.id);
  return { push, pull, drop };
}

const pendingDeletes = new Set<string>();
let busy: Promise<void> | null = null;
let again = false;
const syncListeners = new Set<(on: boolean) => void>();
const setBusy = (on: boolean) => syncListeners.forEach((f) => f(on));

async function syncOnce() {
  const c = db();
  if (!c) return;
  const {
    data: { session },
  } = await c.auth.getSession();
  if (!session) return;
  const uid = session.user.id;

  for (const id of [...pendingDeletes]) {
    await deleteRemote(c, uid, id);
    pendingDeletes.delete(id);
  }

  const { data: rows, error } = await c.from('customer_rooms').select('id, name, data, updated_ms, deleted');
  if (error) throw error;
  const remote = (rows ?? []) as RemoteRoom[];
  const byId = new Map(remote.map((r) => [r.id, r]));
  const todo = plan(await roomTimes(), remote);
  for (const id of todo.drop) await deleteRoom(id, false);
  for (const id of todo.pull) await pullRoom(c, uid, byId.get(id)!).catch(() => undefined);
  for (const id of todo.push) await pushRoom(c, uid, id, byId.get(id));

  // Requests: share this device's list with the account, and bring in the ones sent elsewhere.
  const mine = myRequestRefs();
  if (mine.length) {
    await c
      .from('customer_request_refs')
      .upsert(mine.map((r) => ({ user_id: uid, request_id: r.id, kind: r.kind, sent_ms: r.at })), { onConflict: 'user_id,request_id', ignoreDuplicates: true });
  }
  const { data: refs } = await c.from('customer_request_refs').select('request_id, kind, sent_ms');
  if (refs?.length) {
    skipRequestEvent = true;
    mergeRequestRefs(refs.map((r) => ({ id: r.request_id as string, kind: r.kind as MyRequestRef['kind'], at: Number(r.sent_ms) })));
    skipRequestEvent = false;
  }
}

/** Bring this device and the account in line. Safe to call often; runs one at a time. */
export function syncNow(): Promise<void> {
  if (busy) {
    again = true;
    return busy;
  }
  setBusy(true);
  busy = (async () => {
    do {
      again = false;
      await syncOnce().catch(() => undefined);
    } while (again);
  })().finally(() => {
    busy = null;
    setBusy(false);
  });
  return busy;
}

let timer: ReturnType<typeof setTimeout> | undefined;
const soon = (ms = 4000) => {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
};
let skipRequestEvent = false;
let started = false;

/** Start listening for sign-in and for changes to saved rooms. Call once when the app loads. */
function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const c = db();
  if (!c) return;
  window.addEventListener(ROOMS_EVENT, (e) => {
    const d = (e as CustomEvent<RoomsChange>).detail;
    if (!d?.local) return;
    if (d.deleted) {
      pendingDeletes.add(d.id);
      soon(300);
    } else soon();
  });
  window.addEventListener(MY_REQUESTS_EVENT, () => {
    if (!skipRequestEvent) soon(500);
  });
}

function sessionAccount(s: Session | null): Pick<Account, 'email' | 'name'> {
  const m = (s?.user.user_metadata ?? {}) as { full_name?: string; name?: string };
  return { email: s?.user.email ?? null, name: m.full_name ?? m.name ?? null };
}

/** Read a sign-in error that Supabase or Google sent back in the address, and tidy the address. */
function urlError(): string | null {
  const q = new URLSearchParams(window.location.search);
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const msg = q.get('error_description') ?? h.get('error_description');
  const strip = ['code', 'error', 'error_code', 'error_description', 'state'];
  if (strip.some((k) => q.has(k)) || h.has('error')) {
    strip.forEach((k) => q.delete(k));
    const qs = q.toString();
    history.replaceState(history.state, '', window.location.pathname + (qs ? `?${qs}` : ''));
  }
  return msg ? 'Google sign-in did not finish. Please try again.' : null;
}

export function useAccount(): Account {
  const [a, setA] = useState<Account>({ ready: !accountAvailable(), email: null, name: null, syncing: false, error: null });
  useEffect(() => {
    const c = db();
    if (!c) return;
    start();
    const onBusy = (on: boolean) => setA((x) => ({ ...x, syncing: on }));
    syncListeners.add(onBusy);
    const { data } = c.auth.onAuthStateChange((ev, s) => {
      setA((x) => ({ ...x, ready: true, ...sessionAccount(s) }));
      if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') if (s) void syncNow();
    });
    c.auth.getSession().then(({ data: { session } }) => {
      const error = urlError();
      setA((x) => ({ ...x, ready: true, ...sessionAccount(session), error }));
    });
    return () => {
      syncListeners.delete(onBusy);
      data.subscription.unsubscribe();
    };
  }, []);
  return a;
}
