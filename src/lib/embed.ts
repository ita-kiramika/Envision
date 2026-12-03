/**
 * Helpers for running inside an iframe on kiramika.com (Wix).
 *
 * - Reports content height to the parent so the Wix embed can resize itself.
 * - Reads ?product=<id> (or several, comma-separated) so a product page can
 *   open the planner with that piece already in the tray and on the photo.
 */
export function startHeightReporter() {
  if (window.parent === window) return;
  const send = () =>
    window.parent.postMessage({ type: 'kiramika-room-planner:height', height: document.documentElement.scrollHeight }, '*');
  new ResizeObserver(send).observe(document.documentElement);
  send();
}

export function initialProductIds(): string[] {
  const q = new URLSearchParams(window.location.search).get('product');
  return q ? q.split(',').map((s) => s.trim()).filter(Boolean) : [];
}
