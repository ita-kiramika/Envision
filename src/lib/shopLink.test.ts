import { describe, expect, it } from 'vitest';
import { shopLink } from './shopLink';

describe('shopLink', () => {
  it('tags store links so visits from the planner show in store stats', () => {
    const u = new URL(shopLink('https://www.kiramika.com/product-page/geo-4', 'after save'));
    expect(u.pathname).toBe('/product-page/geo-4');
    expect(u.searchParams.get('utm_source')).toBe('envision');
    expect(u.searchParams.get('utm_medium')).toBe('planner');
    expect(u.searchParams.get('utm_content')).toBe('after-save');
  });
  it('leaves a link it cannot read alone', () => {
    expect(shopLink('products/x', 'details')).toBe('products/x');
  });
});
