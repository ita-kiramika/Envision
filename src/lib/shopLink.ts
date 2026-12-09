/** Adds campaign tags to a store link, so Kiramika's store stats show visits that came from the planner. */
export function shopLink(url: string, from: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set('utm_source', 'envision');
    u.searchParams.set('utm_medium', 'planner');
    u.searchParams.set('utm_content', from.replace(/\s+/g, '-'));
    return u.toString();
  } catch {
    return url;
  }
}
