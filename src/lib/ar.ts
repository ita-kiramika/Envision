import type { Product } from './types';
import { isFlat, realSize } from './scale';

/** How this phone can show a piece in the room: AR Quick Look (iPhone, iPad) or Scene Viewer (Android). */
export type ArWay = 'quicklook' | 'sceneviewer';

export function arWay(ua = navigator.userAgent, doc: Document = document, search = typeof location === 'undefined' ? '' : location.search): ArWay | null {
  // ?ar=test shows the AR buttons on a computer, to check the layout (tapping downloads the iPhone file).
  if (new URLSearchParams(search).get('ar') === 'test') return 'quicklook';
  const a = doc.createElement('a');
  if (a.relList?.supports?.('ar')) return 'quicklook';
  if (/android/i.test(ua) && !/firefox/i.test(ua)) return 'sceneviewer';
  return null;
}

/** Address of the true-size card for one piece, built by the photo tool server. */
export function arFileUrl(server: string, ext: 'glb' | 'usdz', p: Product, aspect: number, base = location.href): string {
  const r = realSize(p, aspect);
  const q = new URLSearchParams({
    img: new URL(p.cutout, base).href,
    w: r.w.toFixed(2),
    h: r.h.toFixed(2),
  });
  if (p.kind === 'wall') q.set('wall', '1');
  else if (isFlat(p)) q.set('flat', '1');
  // Bump when the AR file changes, so phones don't reuse a copy they kept from before.
  q.set('v', '3');
  return `${server}/api/ar/piece.${ext}?${q}`;
}

/** Android intent that opens Scene Viewer in AR, or comes back to this page if it can't. */
export function sceneViewerIntent(glb: string, p: Product, back = location.href): string {
  const q = new URLSearchParams({ file: glb, mode: 'ar_preferred', resizable: 'false', title: p.name });
  if (p.kind === 'wall') q.set('enable_vertical_placement', 'true');
  return (
    `intent://arvr.google.com/scene-viewer/1.2?${q}` +
    `#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;` +
    `S.browser_fallback_url=${encodeURIComponent(back)};end;`
  );
}

/** Open the piece at true size in the phone's own AR viewer. */
export function openInRoom(way: ArWay, server: string, p: Product, aspect: number): void {
  if (way === 'sceneviewer') {
    location.href = sceneViewerIntent(arFileUrl(server, 'glb', p, aspect), p);
    return;
  }
  // AR Quick Look opens from a link marked rel="ar" that holds an image.
  const a = document.createElement('a');
  a.rel = 'ar';
  a.href = arFileUrl(server, 'usdz', p, aspect);
  a.appendChild(document.createElement('img'));
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1000);
}
