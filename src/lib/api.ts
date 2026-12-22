import { createClient } from '@supabase/supabase-js';
import { readSizeGuess, unpackDepth, type DepthMap, type SizeGuess } from './depth';
import type { Product, RoomPhoto } from './types';
import type { RoomScene } from './roomScene';
import { FINISHES, MATS, MAT_MAX, type Framing } from './pictureFrame';

/**
 * Backends:
 * - Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY): catalog, consult requests, consult photos, email notice.
 * - AI server (VITE_AI_URL): object removal only. Optional; the Remove tool is hidden without it.
 * Both keys are public by design. Row-level security only lets customers read active
 * products and submit (never read) consult requests; a customer's browser reads where its own
 * requests stand through the my-requests function, by the random ids it kept.
 */
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const AI_URL = (import.meta.env.VITE_AI_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export const supabase = SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } }) : null;

export const removalAvailable = () => Boolean(AI_URL);

async function photoBlob(room: RoomPhoto): Promise<Blob> {
  return (await fetch(room.src)).blob();
}

async function asRoom(res: Response): Promise<RoomPhoto> {
  if (!res.ok) {
    let msg = 'Something went wrong. Please try again.';
    try {
      msg = (await res.json()).detail ?? msg;
    } catch {
      /* not json */
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const bmp = await createImageBitmap(blob);
  const room = { src: URL.createObjectURL(blob), width: bmp.width, height: bmp.height };
  bmp.close();
  return room;
}

/** Each circled area with what the customer wants done there. Empty note or "Remove it" = erase. */
export async function editAreas(room: RoomPhoto, masks: Blob[], notes: string[]): Promise<RoomPhoto> {
  if (!AI_URL) throw new Error('Photo changes are not available right now.');
  const fd = new FormData();
  fd.append('photo', await photoBlob(room), 'room.jpg');
  masks.forEach((m, i) => fd.append('masks', m, `mask${i}.png`));
  fd.append('notes', JSON.stringify(notes));
  let res: Response;
  try {
    res = await fetch(`${AI_URL}/api/edit`, { method: 'POST', body: fd });
  } catch {
    throw new Error('Our photo tool is waking up. Please try again in a minute.');
  }
  return asRoom(res);
}

/** How far each part of the photo is from the camera. Throws when the photo tool can't say. */
export async function fetchDepth(room: RoomPhoto): Promise<DepthMap> {
  if (!AI_URL) throw new Error('no photo tool');
  const fd = new FormData();
  fd.append('photo', await photoBlob(room), 'room.jpg');
  const res = await fetch(`${AI_URL}/api/depth`, { method: 'POST', body: fd });
  if (!res.ok) throw new Error(`depth ${res.status}`);
  return unpackDepth(await res.arrayBuffer(), room.width, room.height);
}

/** The room as a clean drawing: empty wall and floor, plus an outline for each thing in it. */
export async function fetchScene(room: RoomPhoto): Promise<RoomScene> {
  if (!AI_URL) throw new Error('no photo tool');
  const fd = new FormData();
  fd.append('photo', await photoBlob(room), 'room.jpg');
  // The free photo server can be asleep; give up after 90 seconds so nobody is left waiting.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 90_000);
  try {
    const res = await fetch(`${AI_URL}/api/scene`, { method: 'POST', body: fd, signal: stop.signal });
    if (!res.ok) throw new Error(`scene ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function removeMarked(room: RoomPhoto, mask: Blob): Promise<RoomPhoto> {
  if (!AI_URL) throw new Error('Removing objects is not available right now.');
  const fd = new FormData();
  fd.append('photo', await photoBlob(room), 'room.jpg');
  fd.append('mask', mask, 'mask.png');
  let res: Response;
  try {
    res = await fetch(`${AI_URL}/api/remove`, { method: 'POST', body: fd });
  } catch {
    throw new Error('Our photo tool is waking up. Please try again in a minute.');
  }
  return asRoom(res);
}

interface ProductRow {
  id: string;
  name: string;
  artist: string;
  height_in: number;
  width_in: number | null;
  depth_in: number | null;
  price: string | null;
  cutout_url: string;
  cutout_aspect: number | null;
  thumb_url: string | null;
  product_url: string;
  kind: 'object' | 'wall';
  dims_text: string | null;
  dims_status: string | null;
  description: string | null;
  float_frame?: boolean | null;
  frame_kind?: 'float' | 'frame' | null;
  framing_default?: { finish?: string; mat?: string | null; matIn?: number; matInY?: number; float?: boolean } | null;
  cutout_inset?: number[] | null;
  multiple?: boolean | null;
  categories?: string[] | null;
  price_num?: number | string | null;
  listed_at?: string | null;
  framed_price?: number | string | null;
}

/** A per-piece starting frame, kept only when every part is one Envision knows. */
export function cleanFraming(v: ProductRow['framing_default']): Framing | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const finish = FINISHES.find((f) => f.id === v.finish)?.id;
  const mat = v.mat == null ? null : MATS.find((m) => m.id === v.mat)?.id;
  const matIn = Number(v.matIn);
  if (!finish || mat === undefined || !(matIn >= 0 && matIn <= MAT_MAX)) return undefined;
  const y = v.matInY != null ? Number(v.matInY) : undefined;
  const matInY = y != null && y >= 0 && y <= MAT_MAX ? y : undefined;
  return { finish, mat, matIn, float: v.float ? true : undefined, ...(matInY != null ? { matInY } : {}) };
}

/** A usable margin: four fractions, each 0 to 0.4. */
export function cleanInset(v: number[] | null | undefined): [number, number, number, number] | undefined {
  if (!v || v.length !== 4) return undefined;
  const n = v.map(Number);
  if (n.some((x) => !(x >= 0 && x < 0.4)) || n.every((x) => x === 0)) return undefined;
  return [n[0], n[1], n[2], n[3]];
}

/** Shape of the piece once the margin is trimmed. */
export function innerAspect(aspect: number | undefined, inset?: [number, number, number, number]): number | undefined {
  if (aspect == null || !inset) return aspect;
  return (aspect * (1 - inset[0] - inset[2])) / (1 - inset[1] - inset[3]);
}

/** Cut the store photo margin off a cutout. Returns a local image address, or the original on failure. */
export async function trimCutout(src: string, inset: [number, number, number, number], load: (s: string) => Promise<HTMLImageElement>): Promise<string> {
  try {
    const img = await load(src);
    const W = img.naturalWidth, H = img.naturalHeight;
    const x = Math.round(W * inset[0]), y = Math.round(H * inset[1]);
    const w = Math.round(W * (1 - inset[0] - inset[2])), h = Math.round(H * (1 - inset[1] - inset[3]));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.92));
    return blob ? URL.createObjectURL(blob) : src;
  } catch {
    return src;
  }
}

/** "$1,250.00" -> 1250. Undefined when there's no number. */
export function priceNumber(price: string | null | undefined): number | undefined {
  const m = (price ?? '').replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : undefined;
}

/** Filters Kiramika can hide from the planner in admin. Empty when the setting can't be read. */
export async function fetchHiddenFilters(): Promise<string[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('settings').select('value').eq('key', 'hidden_filters').maybeSingle();
  return Array.isArray(data?.value) ? (data!.value as unknown[]).filter((v): v is string => typeof v === 'string') : [];
}

/** Catalog from Supabase, falling back to the bundled list. */
export async function fetchProducts(): Promise<Product[]> {
  if (supabase) {
    const { data, error } = await supabase
      .from('products')
      .select('id,name,artist,height_in,width_in,depth_in,price,cutout_url,cutout_aspect,thumb_url,product_url,kind,dims_text,dims_status,description,float_frame,frame_kind,framing_default,framed_price,cutout_inset,multiple,categories,price_num,listed_at')
      .order('sort');
    if (!error && data?.length) {
      return (data as ProductRow[]).map((r) => ({
        id: r.id,
        name: r.name,
        artist: r.artist,
        heightIn: Number(r.height_in),
        widthIn: r.width_in != null ? Number(r.width_in) : undefined,
        depthIn: r.depth_in != null ? Number(r.depth_in) : undefined,
        sizeSure: r.dims_status === 'labeled' || r.dims_status === 'confirmed',
        price: r.price ?? undefined,
        cutout: r.cutout_url,
        thumb: r.thumb_url ?? undefined,
        aspect: innerAspect(r.cutout_aspect != null && Number(r.cutout_aspect) > 0 ? Number(r.cutout_aspect) : undefined, cleanInset(r.cutout_inset)),
        inset: cleanInset(r.cutout_inset),
        url: r.product_url,
        kind: r.kind,
        sizeText: r.dims_text ?? undefined,
        description: r.description ?? undefined,
        floatFrame: (r.frame_kind ?? (r.float_frame ? 'float' : null)) === 'float',
        frameKind: r.frame_kind ?? (r.float_frame ? 'float' : undefined),
        framingDefault: cleanFraming(r.framing_default),
        framedPrice: r.framed_price != null && Number(r.framed_price) > 0 ? Number(r.framed_price) : undefined,
        multiple: r.multiple ?? undefined,
        categories: r.categories ?? undefined,
        priceNum: r.price_num != null && Number.isFinite(Number(r.price_num)) ? Number(r.price_num) : priceNumber(r.price),
        listedAt: r.listed_at ?? undefined,
      }));
    }
  }
  return (await fetch('products/products.json')).json();
}

export interface ConsultRequest {
  name: string;
  email: string;
  phone: string;
  preferredTimes: string;
  contactMethod: 'video' | 'phone' | 'in-person';
  message: string;
  editRequests: string;
  pieces: Pick<Product, 'id' | 'name' | 'artist' | 'url'>[];
  website: string; // honeypot
}

const FAIL = 'We could not send your request. Please try again or email info@kiramika.com.';

/** The customer's room as it was when they asked: the photo itself goes up separately. */
export interface ConsultScene {
  width: number;
  height: number;
  cals: import('./types').Calibration[];
  placed: import('./types').Placed[];
}
export interface ConsultRoom {
  photo: Blob;
  name: string;
  scene: ConsultScene;
}
/** A frame line in a frame purchase request. */
export interface FrameLine {
  label: string;
  price: number;
}

// Requests this browser sent, so Your requests can show where each stands (no account needed).
const MINE = 'envision-requests';
export interface MyRequestRef { id: string; kind: 'consult' | 'frame'; at: number }
export function myRequestRefs(): MyRequestRef[] {
  try {
    const l = JSON.parse(localStorage.getItem(MINE) ?? '[]');
    return Array.isArray(l) ? l.filter((x) => typeof x?.id === 'string').slice(0, 30) : [];
  } catch {
    return [];
  }
}
function rememberRequest(r: MyRequestRef) {
  try {
    localStorage.setItem(MINE, JSON.stringify([r, ...myRequestRefs().filter((x) => x.id !== r.id)].slice(0, 30)));
    window.dispatchEvent(new Event(MINE));
  } catch {
    /* private mode */
  }
}
export const MY_REQUESTS_EVENT = MINE;

/** Add requests this customer sent from other devices (from their account) to this device's list. */
export function mergeRequestRefs(list: MyRequestRef[]): boolean {
  const cur = myRequestRefs();
  const have = new Set(cur.map((x) => x.id));
  const add = list.filter((x) => !have.has(x.id));
  if (!add.length) return false;
  try {
    localStorage.setItem(MINE, JSON.stringify([...cur, ...add].sort((a, b) => b.at - a.at).slice(0, 30)));
    window.dispatchEvent(new Event(MINE));
  } catch {
    return false;
  }
  return true;
}

async function upload(path: string, blob: Blob): Promise<string | null> {
  if (!supabase) return null;
  const up = await supabase.storage.from('consult-images').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  return up.error ? null : path;
}

async function asJpeg(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/jpeg') return blob;
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('jpeg'))), 'image/jpeg', 0.9));
}

export async function sendConsult(req: ConsultRequest, image: Blob | null, room?: ConsultRoom | null, frames: FrameLine[] = []): Promise<void> {
  if (req.website) return; // bot
  if (!supabase) throw new Error(FAIL);
  const id = crypto.randomUUID();
  // Still send the request if a photo fails.
  const imagePath = image ? await upload(`consults/${id}.jpg`, image) : null;
  const roomPath = room ? await upload(`consults/${id}-room.jpg`, await asJpeg(room.photo).catch(() => room.photo)) : null;
  const { error } = await supabase.from('consult_requests').insert({
    id,
    name: req.name.trim(),
    email: req.email.trim(),
    phone: req.phone.trim() || null,
    preferred_times: req.preferredTimes.trim() || null,
    contact_method: req.contactMethod,
    message: req.message.trim() || null,
    edit_requests: req.editRequests.trim() || null,
    pieces: req.pieces,
    image_path: imagePath,
    room_path: roomPath,
    room_name: room?.name.slice(0, 120) ?? null,
    scene: roomPath && room ? room.scene : null,
    frames,
  });
  if (error) throw new Error(error.message.includes('email') ? 'Please check your email address.' : FAIL);
  rememberRequest({ id, kind: 'consult', at: Date.now() });
  // Email Kiramika. Fire and forget: the request is already saved.
  supabase.functions.invoke('notify-consult', { body: { id } }).catch(() => undefined);
}

export interface FrameRequest {
  name: string;
  email: string;
  phone: string;
  delivery: 'delivery' | 'pickup';
  address: string;
  message: string;
  pieces: Pick<Product, 'id' | 'name' | 'artist' | 'url'>[];
  frames: FrameLine[];
  estimatedTotal: number | null;
  website: string; // honeypot
}

/** Frame purchase request: only sends Kiramika the request. Nothing is charged; a payment form follows. */
export async function sendFrameRequest(req: FrameRequest, image: Blob | null, room?: ConsultRoom | null): Promise<void> {
  if (req.website) return; // bot
  if (!supabase) throw new Error(FAIL);
  const id = crypto.randomUUID();
  const imagePath = image ? await upload(`consults/${id}.jpg`, image) : null;
  const roomPath = room ? await upload(`consults/${id}-room.jpg`, await asJpeg(room.photo).catch(() => room.photo)) : null;
  const { error } = await supabase.from('consult_requests').insert({
    id,
    kind: 'frame',
    name: req.name.trim(),
    email: req.email.trim(),
    phone: req.phone.trim() || null,
    message: req.message.trim() || null,
    pieces: req.pieces,
    frames: req.frames,
    delivery: req.delivery,
    address: req.delivery === 'delivery' ? req.address.trim() || null : null,
    estimated_total: req.estimatedTotal,
    image_path: imagePath,
    room_path: roomPath,
    room_name: room?.name.slice(0, 120) ?? null,
    scene: roomPath && room ? room.scene : null,
  });
  if (error) throw new Error(error.message.includes('email') ? 'Please check your email address.' : FAIL);
  rememberRequest({ id, kind: 'frame', at: Date.now() });
  supabase.functions.invoke('notify-consult', { body: { id } }).catch(() => undefined);
}

export interface CuratedRoom {
  id: string;
  name: string;
  sentAt: string;
  scene: ConsultScene;
  roomUrl: string | null;
  pictureUrl: string | null;
}
export interface MyRequest {
  id: string;
  kind: 'consult' | 'frame';
  createdAt: string;
  status: string;
  pieces: string[];
  frames: string[];
  delivery: 'delivery' | 'pickup' | null;
  roomName: string | null;
  curated: CuratedRoom | null;
}

/** Where this browser's requests stand, and any room Kiramika curated for them. */
export async function fetchMyRequests(): Promise<MyRequest[]> {
  const ids = myRequestRefs().map((r) => r.id);
  if (!supabase || !ids.length) return [];
  const { data, error } = await supabase.functions.invoke('my-requests', { body: { ids } });
  if (error) throw error;
  return (data?.requests ?? []) as MyRequest[];
}

/** Whether another copy of this piece can go in the photo: not for one-of-a-kind pieces already placed. */
export function canAddAnother(p: { multiple?: boolean } | undefined, placedCount: number): boolean {
  return placedCount === 0 || p?.multiple !== false;
}

/** True size guessed from the photo alone, so measuring is optional. Throws when the photo tool can't say. */
export async function fetchSizeGuess(room: RoomPhoto): Promise<SizeGuess> {
  if (!AI_URL) throw new Error('no photo tool');
  const fd = new FormData();
  fd.append('photo', await photoBlob(room), 'room.jpg');
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 90_000);
  try {
    const res = await fetch(`${AI_URL}/api/size`, { method: 'POST', body: fd, signal: stop.signal });
    if (!res.ok) throw new Error(`size ${res.status}`);
    return readSizeGuess(await res.json(), room.width, room.height);
  } finally {
    clearTimeout(timer);
  }
}
