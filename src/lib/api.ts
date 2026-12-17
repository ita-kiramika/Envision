import { createClient } from '@supabase/supabase-js';
import { readSizeGuess, unpackDepth, type DepthMap, type SizeGuess } from './depth';
import type { Product, RoomPhoto } from './types';
import type { RoomScene } from './roomScene';

/**
 * Backends:
 * - Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY): catalog, consult requests, consult photos, email notice.
 * - AI server (VITE_AI_URL): object removal only. Optional; the Remove tool is hidden without it.
 * Both keys are public by design. Row-level security only lets customers read active
 * products and submit (never read) consult requests.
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
  cutout_inset?: number[] | null;
  multiple?: boolean | null;
  categories?: string[] | null;
  price_num?: number | string | null;
  listed_at?: string | null;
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
      .select('id,name,artist,height_in,width_in,depth_in,price,cutout_url,cutout_aspect,thumb_url,product_url,kind,dims_text,dims_status,description,float_frame,frame_kind,cutout_inset,multiple,categories,price_num,listed_at')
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

export async function sendConsult(req: ConsultRequest, image: Blob | null): Promise<void> {
  if (req.website) return; // bot
  if (!supabase) throw new Error(FAIL);
  const id = crypto.randomUUID();
  let imagePath: string | null = null;
  if (image) {
    const path = `consults/${id}.jpg`;
    const up = await supabase.storage.from('consult-images').upload(path, image, { contentType: 'image/jpeg', upsert: false });
    if (!up.error) imagePath = path; // still send the request if the photo fails
  }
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
  });
  if (error) throw new Error(error.message.includes('email') ? 'Please check your email address.' : FAIL);
  // Email Kiramika. Fire and forget: the request is already saved.
  supabase.functions.invoke('notify-consult', { body: { id } }).catch(() => undefined);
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
