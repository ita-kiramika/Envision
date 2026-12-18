import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ConsultScene } from './api';

/**
 * Kiramika's own view of a customer's consult photo (opened from admin with ?consult=<id>).
 * It uses the admin sign-in saved by the admin page on this same site; customers never get here.
 */
let client: SupabaseClient | null = null;
function db(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return null;
  client ??= createClient(url, key, { auth: { persistSession: true, detectSessionInUrl: false, storageKey: 'kiramika-envision-admin' } });
  return client;
}

export const CURATED_NAME = 'Curated by Kiramika';

export function consultIdFromUrl(): string | null {
  const id = new URLSearchParams(location.search).get('consult');
  return id && /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

export interface ArrangeConsult {
  id: string;
  customer: string;
  roomName: string | null;
  photo: Blob;
  /** What the customer had placed. */
  theirs: ConsultScene;
  /** Kiramika's saved arrangement, if any. */
  draft: { scene: ConsultScene; status: 'draft' | 'sent'; sentAt: string | null } | null;
}

export async function loadConsultToArrange(id: string): Promise<ArrangeConsult> {
  const d = db();
  if (!d) throw new Error('Envision is not set up here.');
  const { data: s } = await d.auth.getSession();
  if (!s.session) throw new Error('Sign in on the admin page first, then open this link again.');
  const { data: c, error } = await d.from('consult_requests').select('id, name, room_path, room_name, scene').eq('id', id).maybeSingle();
  if (error || !c) throw new Error('This request was not found, or this account is not an admin.');
  if (!c.room_path || !c.scene) throw new Error('This request has no room photo to arrange on.');
  const { data: signed } = await d.storage.from('consult-images').createSignedUrl(c.room_path, 3600);
  if (!signed?.signedUrl) throw new Error('Could not open the room photo.');
  const photo = await fetch(signed.signedUrl).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('Could not open the room photo.'))));
  const { data: cu } = await d.from('curated_rooms').select('scene, status, sent_at').eq('consult_id', id).maybeSingle();
  return {
    id: c.id,
    customer: c.name,
    roomName: c.room_name,
    photo,
    theirs: c.scene as ConsultScene,
    draft: cu ? { scene: cu.scene as ConsultScene, status: cu.status, sentAt: cu.sent_at } : null,
  };
}

/** Save Kiramika's arrangement. With send, the customer sees it as a room Curated by Kiramika. */
export async function saveCurated(consultId: string, scene: ConsultScene, send: boolean, picture: Blob | null): Promise<void> {
  const d = db();
  if (!d) throw new Error('Envision is not set up here.');
  let image_path: string | undefined;
  if (send && picture) {
    const path = `curated/${consultId}.jpg`;
    const up = await d.storage.from('consult-images').upload(path, picture, { contentType: 'image/jpeg', upsert: true });
    if (up.error) throw new Error('Could not save the picture.');
    image_path = path;
  }
  const now = new Date().toISOString();
  const row: Record<string, unknown> = { consult_id: consultId, name: CURATED_NAME, scene, updated_at: now };
  if (send) Object.assign(row, { status: 'sent', sent_at: now });
  if (image_path) row.image_path = image_path;
  const { error } = await d.from('curated_rooms').upsert(row, { onConflict: 'consult_id' });
  if (error) throw new Error('Could not save the arrangement.');
}
