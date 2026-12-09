import { describe, expect, it } from 'vitest';
import { isHeic } from './photo';

const fileOf = (bytes: number[], type = '', name = 'x') => Object.assign(new Blob([new Uint8Array(bytes)], { type }), { name });
const ftyp = (brand: string) => [0, 0, 0, 24, ...'ftyp'.split('').map((c) => c.charCodeAt(0)), ...brand.split('').map((c) => c.charCodeAt(0))];

describe('isHeic', () => {
  it('spots HEIC by type, name or header', async () => {
    expect(await isHeic(fileOf([], 'image/heic'))).toBe(true);
    expect(await isHeic(fileOf([], '', 'IMG_1234.HEIC'))).toBe(true);
    expect(await isHeic(fileOf(ftyp('heic')))).toBe(true);
    expect(await isHeic(fileOf(ftyp('mif1')))).toBe(true);
  });
  it('leaves JPEGs alone', async () => {
    expect(await isHeic(fileOf([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0], 'image/jpeg', 'a.jpg'))).toBe(false);
  });
});
