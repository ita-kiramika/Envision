import { describe, expect, it } from 'vitest';
import { artistFrom, autoKind, cleanName, extractDimsText, guessKind, orientToPhoto, parseDims } from '../../supabase/functions/sync-catalog/parse';

// Real dimension lines from kiramika.com listings (Dec 2026).
describe('parseDims extra numbers', () => {
  it('prefers the outside diameter of a planter', () => {
    const r = parseDims('14.0"diameter (interior) 16"diameter (exterior) x 11.5"h', 'object');
    expect(r.heightIn).toBe(11.5);
    expect(r.widthIn).toBe(16);
  });
  it('keeps the third number', () => {
    expect(parseDims('approx. 11.5 x 1 x 5', 'object').depthIn).toBe(5);
    expect(parseDims('12h x 4d x 5w', 'object').depthIn).toBe(4);
    expect(parseDims('10.25(h) x 6.75(w) x 4(l)', 'object').depthIn).toBe(4);
    expect(parseDims('11" Ht, 7" Dia', 'object').depthIn ?? null).toBeNull();
  });
});

describe('parseDims', () => {
  const cases: [string, 'object' | 'wall', number | null, number | null, string][] = [
    ['11" Ht, 7" Dia', 'object', 11, 7, 'labeled'],
    ['9" Ht, 5-1/2" Dia', 'object', 9, 5.5, 'labeled'],
    ['2 sizes, 11" Ht x 6" Dia / 14" Ht x 7-1/2" Dia', 'object', 11, 6, 'labeled'],
    ['11h x 7d x 6w', 'object', 11, 6, 'labeled'],
    ['13.5h x 5d x 5w', 'object', 13.5, 5, 'labeled'],
    ['12(h) x 7(w) x 5(l)', 'object', 12, 7, 'labeled'],
    ['14.0"diameter (interior) 16"diameter (exterior) x 11.5"h', 'object', 11.5, 16, 'labeled'],
    ['ANM1 (large) 8.5"h x 7"d; ANM2 (small white) 5.75"h x 3.5"d', 'object', 8.5, 7, 'labeled'],
    ['approx 11"W x 11"L x 11" H', 'object', 11, 11, 'labeled'],
    ['Object Dimensions: 10 × 4 × 6 in. (H × W × D) Display: Glass dome', 'object', 10, 4, 'labeled'],
    ['9.5 x 3.5', 'object', 9.5, 3.5, 'guess'],
    ['approx. 7.5 x 5.5', 'object', 7.5, 5.5, 'guess'],
    ['15 x 15 x 2-1/4', 'wall', 15, 15, 'guess'],
    ['10 x 8 1/4 x 3/4', 'wall', 10, 8.25, 'guess'],
    ['9" x 12" drawing 11" x17" framed 1 1/2" deep', 'wall', 11, 17, 'guess'],
    ['Unframed: Photogravure 7X7, Paper 9X11 Framed: 16.5X12.5', 'wall', 16.5, 12.5, 'guess'],
    ['28 x 20 framed', 'wall', 28, 20, 'guess'],
    ['approx. 10 oz (pitcher), approx. 2 oz (cups)', 'object', null, null, 'missing'],
    ['varies', 'wall', null, null, 'missing'],
    ['approx. 6" diameter', 'object', null, null, 'missing'],
  ];
  for (const [text, kind, h, w, status] of cases) {
    it(text, () => {
      const r = parseDims(text, kind);
      expect(r.status).toBe(status);
      expect(r.heightIn).toBe(h);
      if (w !== null) expect(r.widthIn).toBe(w);
    });
  }
});

describe('extractDimsText', () => {
  it('reads the labelled dimensions, not a mention of dimensions', () => {
    const d =
      'Signed archival inkjet print. The dimensions listed include a half inch white border. The Details Materials: Archival paper Dimensions (in.): 13 x 9.75 Logistics Availability: Available now';
    expect(extractDimsText(d)).toBe('13 x 9.75');
  });
  it('stops at the next field', () => {
    expect(extractDimsText('Technique: Wheel Dimensions: 11" Ht, 7" Dia Function: Vase')).toBe('11" Ht, 7" Dia');
  });
});

describe('guessKind', () => {
  it('vases are objects', () => expect(guessKind('Peach Ranunculus', 'hand-thrown vase for flowers')).toBe('object'));
  it('prints are wall pieces', () => expect(guessKind('Hot Date (print)', '')).toBe('wall'));
  it('paintings by description', () => expect(guessKind('Teamwork (original)', 'Acrylic on canvas')).toBe('wall'));
});

describe('names', () => {
  it('takes the artist from the store category', () =>
    expect(artistFrom(['All Products', 'Filter by Artist', 'Michael Golden'], 'Peach Ranunculus by Michael Golden')).toBe('Michael Golden'));
  it('strips "by artist" from the name', () => expect(cleanName('Peach Ranunculus by Michael Golden', 'Michael Golden')).toBe('Peach Ranunculus'));
});

import { excerpt } from '../../supabase/functions/sync-catalog/parse';
describe('excerpt', () => {
  it('stops before the spec lines', () => {
    expect(excerpt('A glazed vessel made in Brooklyn with care. Dimensions: 12 x 8 in. Care: hand wash')).toBe('A glazed vessel made in Brooklyn with care.');
  });
  it('cuts long text at a sentence', () => {
    const long = 'One sentence here. '.repeat(40);
    const e = excerpt(long, 100);
    expect(e.length).toBeLessThanOrEqual(100);
    expect(e.endsWith('.')).toBe(true);
  });
});

describe('autoKind', () => {
  it('is sure when the name says it', () => {
    expect(autoKind('Elke (Print)', 'Archival inkjet print')).toMatchObject({ kind: 'wall', sure: true });
    expect(autoKind('Seafoam Vase', '')).toMatchObject({ kind: 'object', sure: true });
  });
  it('asks when the name says both', () => {
    expect(autoKind('Vase print', '').sure).toBe(false);
  });
  it('follows the artist when every other piece is one type', () => {
    expect(autoKind("It's Her Recipe", 'Enjoyed at gatherings.', { wall: 4, object: 0 })).toMatchObject({ kind: 'wall', sure: true });
  });
  it('asks when the artist has too few pieces or a mix', () => {
    expect(autoKind('Untitled', '', { wall: 2, object: 0 }).sure).toBe(false);
    expect(autoKind('Untitled', '', { wall: 3, object: 1 }).sure).toBe(false);
  });
  it('asks when the description points the other way', () => {
    expect(autoKind('Untitled', 'A small vase for one stem', { wall: 5, object: 0 }).sure).toBe(false);
  });
});

describe('fixes from the Dec 21 size check', () => {
  it('reads a bare fraction as a fraction', () => expect(parseDims('10 x 8 1/4 x 3/4', 'wall').depthIn).toBe(0.75));
  it('"d" with no width is the diameter', () => {
    const r = parseDims('ANM1 (large) 8.5"h x 7"d', 'object');
    expect([r.heightIn, r.widthIn, r.depthIn ?? null]).toEqual([8.5, 7, null]);
  });
  it('"d" beside a width is the depth', () => {
    const r = parseDims('12h x 4d x 5w', 'object');
    expect([r.widthIn, r.depthIn]).toEqual([5, 4]);
  });
  it('an empty Dimensions line has no size', () => expect(extractDimsText('Dimensions: Logistics: ships in 2 weeks')).toBeNull());
});

describe('orientToPhoto', () => {
  const g = (h: number, w: number, d?: number) => ({ heightIn: h, widthIn: w, depthIn: d ?? null, status: 'guess' as const });
  it('turns a wall piece written width first', () => expect(orientToPhoto(g(12.5, 18), 'wall', 0.74)).toMatchObject({ heightIn: 18, widthIn: 12.5 }));
  it('keeps a wall piece that already matches', () => expect(orientToPhoto(g(20, 16), 'wall', 0.8)).toMatchObject({ heightIn: 20, widthIn: 16 }));
  it('keeps a square-ish call that is not clear', () => expect(orientToPhoto(g(20.5, 22.5), 'wall', 0.95)).toMatchObject({ heightIn: 20.5, widthIn: 22.5 }));
  it('finds an object\'s height among three numbers', () =>
    expect(orientToPhoto(g(11.5, 1, 5), 'object', 2.3)).toMatchObject({ heightIn: 5, widthIn: 11.5, depthIn: 1 }));
  it('never touches labeled sizes', () =>
    expect(orientToPhoto({ heightIn: 12, widthIn: 5, depthIn: 4, status: 'labeled' }, 'object', 3)).toMatchObject({ heightIn: 12 }));
});
