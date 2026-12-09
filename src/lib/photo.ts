import type { RoomPhoto } from './types';

/**
 * Read a customer photo entirely in the browser (nothing is uploaded),
 * apply its EXIF rotation, and downscale very large phone photos so dragging stays smooth.
 */
export async function readRoomPhoto(file: File, maxSide = 2400): Promise<RoomPhoto> {
  const heic = await isHeic(file);
  if (!heic && file.type && !file.type.startsWith('image/')) throw new Error('Please choose a photo (JPG, PNG or WebP).');
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (!heic) throw new Error('We could not open that photo. Please try a JPG or PNG.');
    // Safari opens iPhone HEIC photos; other browsers get it converted here. The converter
    // (about 1 MB) loads only now, when someone picks an iPhone photo.
    try {
      bmp = await createImageBitmap(await heicToJpeg(file), { imageOrientation: 'from-image' });
    } catch {
      throw new Error(HEIC_HELP);
    }
  }
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k);
  const h = Math.round(bmp.height * k);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read photo'))), 'image/jpeg', 0.92));
  return { src: URL.createObjectURL(blob), width: w, height: h };
}

/** Converts an iPhone HEIC photo to JPEG in the browser (first image of a burst or live photo). */
export async function heicToJpeg(file: Blob): Promise<Blob> {
  const { default: heic2any } = await import('heic2any');
  const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 });
  return Array.isArray(out) ? out[0] : out;
}

export const HEIC_HELP =
  "We couldn't open this iPhone photo. Open this page in Safari, or send yourself the photo as a JPG " +
  '(on iPhone, share it from Photos by email or AirDrop to a Mac; on a Mac, open it in Preview and choose File, Export, JPEG).';

/** True for HEIC/HEIF photos, by type, name or the file's own header (some browsers give no type). */
export async function isHeic(file: Blob & { name?: string }): Promise<boolean> {
  if (/hei[cf]/i.test(file.type)) return true;
  if (/\.hei[cf]$/i.test(file.name ?? '')) return true;
  try {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const box = String.fromCharCode(...head.slice(4, 12));
    return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(box);
  } catch {
    return false;
  }
}
