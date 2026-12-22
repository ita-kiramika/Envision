// Filters and sort for the list of pieces, matching the shop page on kiramika.com.
// Within a group a piece needs any ticked choice; across groups it needs all of them.
import type { Product } from './types';
import { canFloat } from './floatFrame';
import { canFrame } from './pictureFrame';

export type FilterGroup = 'price' | 'frame' | 'category' | 'availability' | 'fulfillment' | 'artist';
export const FILTER_GROUPS: { key: FilterGroup; label: string }[] = [
  { key: 'price', label: 'Price' },
  { key: 'frame', label: 'Frame' },
  { key: 'category', label: 'Category' },
  { key: 'availability', label: 'Availability' },
  { key: 'fulfillment', label: 'Fulfillment' },
  { key: 'artist', label: 'Artist' },
];

/** Envision's own frame choices, not shop categories. */
export const FRAME_THAMES = 'Envision with a Thames floating frame';
export const FRAME_FRAMED = 'Envision framed';
const FRAMES = [FRAME_THAMES, FRAME_FRAMED];

const AVAILABILITY = ['Made to Order', 'Available Now'];
const FULFILLMENT = ['Domestic Shipping', 'NYC Pickup'];
/** The shop's own order for its categories; any new ones follow in A to Z order. */
const CATEGORY_ORDER = ['Functional Art', 'Decorative Art', 'Ceramics', 'Wall Art', 'Prints', 'Judaica', 'Photography'];

export type SortKey = 'featured' | 'newest' | 'price-asc' | 'price-desc' | 'name-asc' | 'name-desc';
export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'featured', label: 'Featured' },
  { key: 'newest', label: 'Newest' },
  { key: 'price-desc', label: 'Price: high to low' },
  { key: 'price-asc', label: 'Price: low to high' },
  { key: 'name-asc', label: 'Name: A to Z' },
  { key: 'name-desc', label: 'Name: Z to A' },
];

export interface Filters {
  frame: string[];
  category: string[];
  availability: string[];
  fulfillment: string[];
  artist: string[];
  /** Whole dollars; undefined means no limit. */
  priceMin?: number;
  priceMax?: number;
}
export const NO_FILTERS: Filters = { frame: [], category: [], availability: [], fulfillment: [], artist: [] };

type ListGroup = Exclude<FilterGroup, 'price'>;
const LIST_GROUPS = ['frame', 'category', 'availability', 'fulfillment', 'artist'] as const;

/**
 * Kiramika's hidden list (settings.hidden_filters) holds whole groups ("category") and single
 * choices inside a group ("category:Judaica"). A hidden choice isn't offered and doesn't filter.
 */
export const optionKey = (g: ListGroup, value: string) => `${g}:${value}`;
const shownValues = (g: ListGroup, values: string[], hidden: string[]) => values.filter((v) => !hidden.includes(optionKey(g, v)));

function valuesOf(p: Product, g: ListGroup): string[] {
  if (g === 'artist') return p.artist ? [p.artist] : [];
  if (g === 'frame') return [...(canFloat(p) ? [FRAME_THAMES] : []), ...(canFrame(p) ? [FRAME_FRAMED] : [])];
  const cats = p.categories ?? [];
  if (g === 'availability') return cats.filter((c) => AVAILABILITY.includes(c));
  if (g === 'fulfillment') return cats.filter((c) => FULFILLMENT.includes(c));
  return cats.filter((c) => !AVAILABILITY.includes(c) && !FULFILLMENT.includes(c));
}

/**
 * The choices in each group, with how many pieces have each. Only choices some piece has, and
 * none that Kiramika hid in admin.
 */
export function filterOptions(products: Product[], hidden: string[] = []): Record<ListGroup, { value: string; count: number }[]> & { priceLow?: number; priceHigh?: number } {
  const count = (g: ListGroup) => {
    const m = new Map<string, number>();
    for (const p of products) for (const v of shownValues(g, valuesOf(p, g), hidden)) m.set(v, (m.get(v) ?? 0) + 1);
    return m;
  };
  const ordered = (m: Map<string, number>, order: string[]) =>
    [...m.keys()]
      .sort((a, b) => {
        const ia = order.indexOf(a), ib = order.indexOf(b);
        if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        return a.localeCompare(b);
      })
      .map((value) => ({ value, count: m.get(value)! }));
  const prices = products.map((p) => p.priceNum).filter((n): n is number => n != null);
  return {
    frame: ordered(count('frame'), FRAMES),
    category: ordered(count('category'), CATEGORY_ORDER),
    availability: ordered(count('availability'), AVAILABILITY),
    fulfillment: ordered(count('fulfillment'), FULFILLMENT),
    artist: ordered(count('artist'), []),
    priceLow: prices.length ? Math.floor(Math.min(...prices)) : undefined,
    priceHigh: prices.length ? Math.ceil(Math.max(...prices)) : undefined,
  };
}

/** How many filters are on, leaving out groups Kiramika has hidden. */
export function activeCount(f: Filters, hidden: string[] = []): number {
  let n = 0;
  for (const g of LIST_GROUPS) if (!hidden.includes(g)) n += shownValues(g, f[g], hidden).length;
  if (!hidden.includes('price') && (f.priceMin != null || f.priceMax != null)) n++;
  return n;
}

export function applyFilters(products: Product[], f: Filters, hidden: string[] = []): Product[] {
  return products.filter((p) => {
    for (const g of LIST_GROUPS) {
      const want = hidden.includes(g) ? [] : shownValues(g, f[g], hidden);
      if (!want.length) continue;
      const have = valuesOf(p, g);
      if (!want.some((v) => have.includes(v))) return false;
    }
    if (!hidden.includes('price') && (f.priceMin != null || f.priceMax != null)) {
      if (p.priceNum == null) return false;
      if (f.priceMin != null && p.priceNum < f.priceMin) return false;
      if (f.priceMax != null && p.priceNum > f.priceMax) return false;
    }
    return true;
  });
}

/**
 * For admin: every choice the shop's pieces have in each group, hidden or not, with counts.
 * Rows need only categories and artist; the frame choices are Envision's own two.
 */
export function catalogChoices(rows: { categories?: string[] | null; artist?: string | null }[]): Record<ListGroup, { value: string; count: number }[]> {
  const o = filterOptions(rows.map((r, i) => ({ id: String(i), name: '', artist: r.artist ?? '', heightIn: 1, cutout: '', url: '', categories: r.categories ?? [] }) as Product));
  return { ...o, frame: FRAMES.map((value) => ({ value, count: 0 })) };
}

/** Sorted copy. Pieces with no price or listing date go last for those sorts. */
export function sortPieces(products: Product[], key: SortKey): Product[] {
  const out = [...products];
  const byNum = (get: (p: Product) => number | undefined, dir: 1 | -1) =>
    out.sort((a, b) => {
      const x = get(a), y = get(b);
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      return (x - y) * dir;
    });
  if (key === 'price-asc') byNum((p) => p.priceNum, 1);
  else if (key === 'price-desc') byNum((p) => p.priceNum, -1);
  else if (key === 'newest') byNum((p) => (p.listedAt ? Date.parse(p.listedAt) : undefined), -1);
  else if (key === 'name-asc') out.sort((a, b) => a.name.localeCompare(b.name));
  else if (key === 'name-desc') out.sort((a, b) => b.name.localeCompare(a.name));
  return out;
}
