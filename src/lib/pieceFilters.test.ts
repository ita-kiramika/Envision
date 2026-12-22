import { describe, expect, it } from 'vitest';
import { activeCount, applyFilters, catalogChoices, filterOptions, FRAME_FRAMED, FRAME_THAMES, NO_FILTERS, sortPieces } from './pieceFilters';
import { priceNumber } from './api';
import type { Product } from './types';

const p = (id: string, extra: Partial<Product>): Product => ({ id, name: id, artist: 'A', heightIn: 10, cutout: '', url: '', ...extra });
const list = [
  p('vase', { artist: 'Ita', priceNum: 260, categories: ['Ceramics', 'Functional Art', 'Available Now', 'NYC Pickup'], listedAt: '2026-12-13T00:00:00Z' }),
  p('print', { artist: 'Goldie', priceNum: 85, categories: ['Wall Art', 'Made to Order', 'Domestic Shipping', 'NYC Pickup'], listedAt: '2026-08-01T00:00:00Z' }),
  p('canvas', { artist: 'Joseph', priceNum: 380, categories: ['Wall Art', 'Decorative Art', 'Available Now', 'Domestic Shipping'], listedAt: '2026-12-08T00:00:00Z' }),
  p('mystery', { artist: 'Joseph' }),
];

describe('piece filters', () => {
  it('offers the two Envision frame choices', () => {
    const framed = [
      p('canvas', { kind: 'wall', heightIn: 12, widthIn: 12, floatFrame: true, frameKind: 'float' }),
      p('print', { kind: 'wall', heightIn: 10, widthIn: 8, frameKind: 'frame' }),
      p('vase', { kind: 'object' }),
    ];
    expect(filterOptions(framed).frame.map((c) => c.value)).toEqual([FRAME_THAMES, FRAME_FRAMED]);
    expect(applyFilters(framed, { ...NO_FILTERS, frame: [FRAME_THAMES] }).map((x) => x.id)).toEqual(['canvas']);
    expect(applyFilters(framed, { ...NO_FILTERS, frame: [FRAME_THAMES, FRAME_FRAMED] }).map((x) => x.id)).toEqual(['canvas', 'print']);
  });

  it('lists choices in the shop order with counts', () => {
    const o = filterOptions(list);
    expect(o.category.map((c) => c.value)).toEqual(['Functional Art', 'Decorative Art', 'Ceramics', 'Wall Art']);
    expect(o.category.find((c) => c.value === 'Wall Art')?.count).toBe(2);
    expect(o.availability.map((c) => c.value)).toEqual(['Made to Order', 'Available Now']);
    expect(o.fulfillment.map((c) => c.value)).toEqual(['Domestic Shipping', 'NYC Pickup']);
    expect(o.priceLow).toBe(85);
    expect(o.priceHigh).toBe(380);
  });

  it('needs any choice within a group and every group', () => {
    const ids = (f: typeof NO_FILTERS) => applyFilters(list, f).map((x) => x.id);
    expect(ids({ ...NO_FILTERS, category: ['Ceramics', 'Wall Art'] })).toEqual(['vase', 'print', 'canvas']);
    expect(ids({ ...NO_FILTERS, category: ['Wall Art'], availability: ['Available Now'] })).toEqual(['canvas']);
    expect(ids({ ...NO_FILTERS, artist: ['Joseph'] })).toEqual(['canvas', 'mystery']);
    expect(ids({ ...NO_FILTERS, priceMin: 100, priceMax: 300 })).toEqual(['vase']);
  });

  it('ignores a group Kiramika hid', () => {
    const f = { ...NO_FILTERS, category: ['Ceramics'] };
    expect(applyFilters(list, f, ['category'])).toHaveLength(4);
    expect(activeCount(f, ['category'])).toBe(0);
    expect(activeCount({ ...f, priceMax: 200 })).toBe(2);
  });

  it('sorts by price with unpriced pieces last', () => {
    expect(sortPieces(list, 'price-desc').map((x) => x.id)).toEqual(['canvas', 'vase', 'print', 'mystery']);
    expect(sortPieces(list, 'price-asc').map((x) => x.id)).toEqual(['print', 'vase', 'canvas', 'mystery']);
    expect(sortPieces(list, 'newest')[0].id).toBe('vase');
    expect(sortPieces(list, 'featured').map((x) => x.id)).toEqual(list.map((x) => x.id));
  });

  it('reads a number from a shop price', () => {
    expect(priceNumber('$1,250.00')).toBe(1250);
    expect(priceNumber(null)).toBeUndefined();
  });
});

describe('choices hidden in admin', () => {
  const hidden = ['category:Ceramics', 'availability:Made to Order'];
  it('are not offered', () => {
    const o = filterOptions(list, hidden);
    expect(o.category.map((c) => c.value)).toEqual(['Functional Art', 'Decorative Art', 'Wall Art']);
    expect(o.availability.map((c) => c.value)).toEqual(['Available Now']);
  });
  it('do not filter or count, even if picked before they were hidden', () => {
    const f = { ...NO_FILTERS, category: ['Ceramics'] };
    expect(applyFilters(list, f, hidden).length).toBe(list.length);
    expect(activeCount(f, hidden)).toBe(0);
    expect(applyFilters(list, { ...NO_FILTERS, category: ['Ceramics', 'Wall Art'] }, hidden).map((x) => x.id)).toEqual(['print', 'canvas']);
  });
  it('admin still lists every choice', () => {
    const c = catalogChoices([{ categories: ['Ceramics', 'Judaica', 'NYC Pickup'], artist: 'Ita' }, { categories: ['Judaica'], artist: 'Goldie' }]);
    expect(c.category).toEqual([{ value: 'Ceramics', count: 1 }, { value: 'Judaica', count: 2 }]);
    expect(c.fulfillment.map((x) => x.value)).toEqual(['NYC Pickup']);
    expect(c.artist.map((x) => x.value)).toEqual(['Goldie', 'Ita']);
    expect(c.frame.map((x) => x.value)).toEqual([FRAME_THAMES, FRAME_FRAMED]);
  });
});
