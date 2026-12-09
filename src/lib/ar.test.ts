import { describe, expect, it } from 'vitest';
import type { Product } from './types';
import { arFileUrl, arWay, sceneViewerIntent } from './ar';

const vase: Product = {
  id: 'v1', name: 'Tall Vase', artist: 'A', heightIn: 12, widthIn: 6, sizeSure: true,
  cutout: 'products/vase.webp', url: 'https://example.com/v',
};
const print: Product = { ...vase, id: 'p1', name: 'Print & Co', kind: 'wall', heightIn: 20, widthIn: 16 };

const fakeDoc = (ar: boolean) =>
  ({ createElement: () => ({ relList: { supports: (t: string) => ar && t === 'ar' } }) }) as unknown as Document;

describe('arWay', () => {
  it('uses Quick Look where links can open AR', () => {
    expect(arWay('Mozilla/5.0 (iPhone)', fakeDoc(true))).toBe('quicklook');
  });
  it('uses Scene Viewer on Android Chrome, not Firefox', () => {
    expect(arWay('Mozilla/5.0 (Linux; Android 14) Chrome/120', fakeDoc(false))).toBe('sceneviewer');
    expect(arWay('Mozilla/5.0 (Android 14; Mobile) Firefox/120', fakeDoc(false))).toBeNull();
  });
  it('offers nothing on a desktop', () => {
    expect(arWay('Mozilla/5.0 (Macintosh) Chrome/120', fakeDoc(false))).toBeNull();
  });
});

describe('arFileUrl', () => {
  it('sends the full image address and the true size in inches', () => {
    const u = new URL(arFileUrl('https://ai.example', 'glb', vase, 0.5, 'https://envision.kiramika.com/'));
    expect(u.pathname).toBe('/api/ar/piece.glb');
    expect(u.searchParams.get('img')).toBe('https://envision.kiramika.com/products/vase.webp');
    expect(Number(u.searchParams.get('h'))).toBeCloseTo(12);
    expect(Number(u.searchParams.get('w'))).toBeCloseTo(6);
    expect(u.searchParams.get('wall')).toBeNull();
  });
  it('marks wall pieces so they hang', () => {
    const u = new URL(arFileUrl('https://ai.example', 'usdz', print, 0.8, 'https://envision.kiramika.com/'));
    expect(u.pathname).toBe('/api/ar/piece.usdz');
    expect(u.searchParams.get('wall')).toBe('1');
  });
});

describe('sceneViewerIntent', () => {
  it('opens Scene Viewer in AR and falls back to the page', () => {
    const s = sceneViewerIntent('https://ai.example/api/ar/piece.glb?w=1', print, 'https://envision.kiramika.com/');
    expect(s.startsWith('intent://arvr.google.com/scene-viewer/1.2?')).toBe(true);
    const q = new URLSearchParams(s.slice(s.indexOf('?') + 1, s.indexOf('#')));
    expect(q.get('file')).toBe('https://ai.example/api/ar/piece.glb?w=1');
    expect(q.get('mode')).toBe('ar_preferred');
    expect(q.get('title')).toBe('Print & Co');
    expect(q.get('enable_vertical_placement')).toBe('true');
    expect(s).toContain('S.browser_fallback_url=https%3A%2F%2Fenvision.kiramika.com%2F;end;');
  });
});
