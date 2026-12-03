import type { RoomPhoto } from './types';

/**
 * Read a customer photo entirely in the browser (nothing is uploaded),
 * apply its EXIF rotation, and downscale very large phone photos so dragging stays smooth.
 */
export async function readRoomPhoto(file: File, maxSide = 2400): Promise<RoomPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a photo (JPG, PNG or HEIC converted to JPG).');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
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
