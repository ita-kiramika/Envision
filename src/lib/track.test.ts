import { describe, expect, it, vi } from 'vitest';
vi.mock('./api', () => ({ supabase: null }));
vi.stubGlobal('localStorage', undefined);
vi.stubGlobal('sessionStorage', undefined);
const { utmTags } = await import('./track');

describe('utmTags', () => {
  it('keeps standard campaign names and skips empty ones', () => {
    expect(utmTags(new URLSearchParams('utm_source=instagram&utm_medium=social&utm_campaign=holiday&utm_term=&x=1'))).toEqual({
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'holiday',
    });
  });
});
