import { supabase } from './api';

/**
 * Anonymous usage events for Kiramika's admin page. No photos, names or emails:
 * a random visitor id (kept on this device) and a session id (this tab).
 */
export type EventName =
  | 'visit' | 'photo_added' | 'tidy_preview' | 'tidy_kept' | 'measured' | 'piece_added'
  | 'details_opened' | 'shop_clicked' | 'picture_saved' | 'consult_opened' | 'consult_sent' | 'room_reopened' | 'sample_room'
  | 'drawing_view' | 'ar_open' | 'tidy_up' | 'room_ready' | 'frame_chosen' | 'filter_used' | 'sort_used' | 'frame_request_opened' | 'frame_request_sent';

const rid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 36);

function stored(store: Storage | undefined, key: string): string {
  try {
    let v = store?.getItem(key);
    if (!v) {
      v = rid();
      store?.setItem(key, v);
    }
    return v;
  } catch {
    return rid();
  }
}

const visitor = stored(typeof localStorage !== 'undefined' ? localStorage : undefined, 'kiramika-envision-visitor');
const session = stored(typeof sessionStorage !== 'undefined' ? sessionStorage : undefined, 'kiramika-envision-session');

function device(): 'phone' | 'tablet' | 'desktop' {
  const w = Math.min(screen.width, screen.height);
  if (matchMedia('(pointer: coarse)').matches) return w < 600 ? 'phone' : 'tablet';
  return 'desktop';
}

const off = () => /^(localhost|127\.)/.test(location.hostname) || navigator.webdriver;

export function track(name: EventName, productId?: string | null, props: Record<string, string | number | boolean> = {}) {
  if (!supabase || off()) return;
  supabase
    .from('analytics_events')
    .insert({ visitor_id: visitor, session_id: session, name, product_id: productId ?? null, props, device: device() })
    .then(() => undefined, () => undefined);
}

/** Where this visit came from: a campaign tag, a product page, another site, or direct. */
export function trackVisit() {
  const q = new URLSearchParams(location.search);
  let source = q.get('utm_source') ?? '';
  const ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
  if (!source && q.get('product')) source = 'kiramika.com product page';
  if (!source && ref && ref !== location.hostname) source = ref;
  if (!supabase || off()) return;
  supabase
    .from('analytics_events')
    .insert({
      visitor_id: visitor,
      session_id: session,
      name: 'visit',
      product_id: q.get('product'),
      props: { source: source || 'direct', ...utmTags(q) },
      referrer: document.referrer.slice(0, 500) || null,
      device: device(),
    })
    .then(() => undefined, () => undefined);
}

/** Campaign tags under their standard names, so they line up with Wix and Google reports. */
export function utmTags(q: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    const v = q.get(k)?.trim();
    if (v) out[k] = v.slice(0, 100);
  }
  return out;
}

/**
 * Live presence for the admin page's "On the planner now". Nothing is stored:
 * each open planner announces its current step until the tab closes.
 */
type LiveState = { step: string; pieces: number; device: string; since: number };
let live: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
let liveReady = false;
const liveState: LiveState = { step: 'photo', pieces: 0, device: 'desktop', since: Date.now() };

export function setLive(step: string, pieces: number) {
  if (!supabase || off()) return;
  liveState.step = step;
  liveState.pieces = pieces;
  liveState.device = device();
  if (!live) {
    live = supabase.channel('envision-live', { config: { presence: { key: session } } });
    live.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        liveReady = true;
        live?.track({ ...liveState });
      }
    });
    return;
  }
  if (liveReady) live.track({ ...liveState });
}
