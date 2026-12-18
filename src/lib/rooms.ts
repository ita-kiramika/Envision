import type { Calibration, Placed, RoomPhoto } from './types';
import type { Furniture, RoomScene } from './roomScene';
import type { SizeGuess } from './depth';

/** How the room was set up in the Room step: drawing or photo, things taken out, furniture added. */
export interface RoomPrepSaved { look: 'photo' | 'drawing'; hidden: number[]; furniture: Furniture[] }

/**
 * Saved rooms live in the customer's own browser (IndexedDB), so no account is needed. They stay
 * until the customer deletes them or clears site data. A customer who signs in with Google also
 * gets a copy kept with their account (see account.ts), so the rooms follow them to other devices.
 */
export interface SavedRoom {
  id: string;
  name: string;
  updatedAt: number;
  photo: Blob;
  width: number;
  height: number;
  thumb: Blob;
  cals: Calibration[];
  placed: Placed[];
  prep?: RoomPrepSaved;
  /** What the photo server found in the photo, so reopening a room doesn't wait for it again. */
  scene?: RoomScene;
  /** The size estimate from the photo, so reopening a room doesn't work it out again. */
  guess?: SizeGuess;
  /** When anything about the room last changed, a rename included; used to tell which device's copy is newer. */
  changedAt?: number;
}
export const changedAt = (r: Pick<SavedRoom, 'updatedAt' | 'changedAt'>) => r.changedAt ?? r.updatedAt;

/** Fired on window when saved rooms change. `local` is false when the change came from the account copy. */
export const ROOMS_EVENT = 'envision-rooms';
export interface RoomsChange { id: string; deleted?: boolean; local: boolean }
function changed(d: RoomsChange) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<RoomsChange>(ROOMS_EVENT, { detail: d }));
}
export type RoomSummary = Pick<SavedRoom, 'id' | 'name' | 'updatedAt' | 'thumb'> & { pieces: number };

const DB = 'kiramika-envision';
const STORE = 'rooms';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      res(req.result);
    };
    t.onerror = () => rej(t.error);
  });
}

export const roomsSupported = () => typeof indexedDB !== 'undefined';

export async function listRooms(): Promise<RoomSummary[]> {
  if (!roomsSupported()) return [];
  try {
    const all = await tx<SavedRoom[]>('readonly', (s) => s.getAll());
    return all
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ id, name, updatedAt, thumb, placed }) => ({ id, name, updatedAt, thumb, pieces: placed.length }));
  } catch {
    return [];
  }
}

export const getRoom = (id: string) => tx<SavedRoom | undefined>('readonly', (s) => s.get(id));
export async function deleteRoom(id: string, local = true) {
  await tx('readwrite', (s) => s.delete(id));
  changed({ id, deleted: true, local });
}

/** Every saved room's id and change time, for syncing. */
export async function roomTimes(): Promise<{ id: string; changedAt: number }[]> {
  if (!roomsSupported()) return [];
  const all = await tx<SavedRoom[]>('readonly', (s) => s.getAll());
  return all.map((r) => ({ id: r.id, changedAt: changedAt(r) }));
}

/** Store a room exactly as given (a copy brought down from the customer's account). */
export async function putRoom(r: SavedRoom) {
  await tx('readwrite', (s) => s.put(r));
  changed({ id: r.id, local: false });
}

async function thumbnail(photo: Blob, side = 320): Promise<Blob> {
  const bmp = await createImageBitmap(photo);
  const k = side / Math.max(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.8));
}

// Re-reading the same object URL on every autosave is wasteful; remember the blob per URL.
const blobs = new Map<string, Promise<{ photo: Blob; thumb: Blob }>>();

export async function saveRoom(r: { id: string; name: string; room: RoomPhoto; cals: Calibration[]; placed: Placed[]; prep?: RoomPrepSaved; scene?: RoomScene; guess?: SizeGuess }) {
  let b = blobs.get(r.room.src);
  if (!b) {
    b = fetch(r.room.src)
      .then((x) => x.blob())
      .then(async (photo) => ({ photo, thumb: await thumbnail(photo) }));
    blobs.set(r.room.src, b);
  }
  const { photo, thumb } = await b;
  const rec: SavedRoom = {
    id: r.id,
    name: r.name,
    updatedAt: Date.now(),
    photo,
    thumb,
    width: r.room.width,
    height: r.room.height,
    cals: r.cals,
    placed: r.placed,
    prep: r.prep,
    scene: r.scene,
    guess: r.guess,
  };
  rec.changedAt = rec.updatedAt;
  await tx('readwrite', (s) => s.put(rec));
  changed({ id: r.id, local: true });
}

/** Give a saved room a new name, keeping when it was last changed. */
export async function renameRoom(id: string, name: string) {
  const r = await getRoom(id);
  if (!r) return;
  await tx('readwrite', (s) => s.put({ ...r, name, changedAt: Date.now() }));
  changed({ id, local: true });
}

/** Keep the size estimate with a saved room once it arrives. */
export async function saveRoomGuess(id: string, guess: SizeGuess) {
  if (!roomsSupported()) return;
  const r = await getRoom(id);
  if (!r || r.guess) return;
  await tx('readwrite', (s) => s.put({ ...r, guess, changedAt: Date.now() }));
  changed({ id, local: true });
}
