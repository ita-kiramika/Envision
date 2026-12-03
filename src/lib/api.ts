import type { Product, RoomPhoto } from './types';

/** API base, e.g. https://planner-api.kiramika.com. Empty = same origin. */
export const API = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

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
  const src = URL.createObjectURL(blob);
  const bmp = await createImageBitmap(blob);
  const room = { src, width: bmp.width, height: bmp.height };
  bmp.close();
  return room;
}

export async function enhancePhoto(room: RoomPhoto): Promise<RoomPhoto> {
  const fd = new FormData();
  fd.append('photo', await photoBlob(room), 'room.jpg');
  return asRoom(await fetch(`${API}/api/enhance`, { method: 'POST', body: fd }));
}

export async function removeMarked(room: RoomPhoto, mask: Blob): Promise<RoomPhoto> {
  const fd = new FormData();
  fd.append('photo', await photoBlob(room), 'room.jpg');
  fd.append('mask', mask, 'mask.png');
  return asRoom(await fetch(`${API}/api/remove`, { method: 'POST', body: fd }));
}

/** Catalog from the API, falling back to the bundled list (works with no server). */
export async function fetchProducts(): Promise<Product[]> {
  try {
    const r = await fetch(`${API}/api/products`);
    if (r.ok) return await r.json();
  } catch {
    /* fall through */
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

export async function sendConsult(req: ConsultRequest, image: Blob | null): Promise<void> {
  const fd = new FormData();
  fd.append('name', req.name);
  fd.append('email', req.email);
  fd.append('phone', req.phone);
  fd.append('preferred_times', req.preferredTimes);
  fd.append('contact_method', req.contactMethod);
  fd.append('message', req.message);
  fd.append('edit_requests', req.editRequests);
  fd.append('pieces', JSON.stringify(req.pieces));
  fd.append('website', req.website);
  if (image) fd.append('image', image, 'arrangement.jpg');
  const r = await fetch(`${API}/api/consult`, { method: 'POST', body: fd });
  if (!r.ok) {
    let msg = 'We could not send your request. Please try again or email info@kiramika.com.';
    try {
      msg = (await r.json()).detail ?? msg;
    } catch {
      /* not json */
    }
    throw new Error(msg);
  }
}
