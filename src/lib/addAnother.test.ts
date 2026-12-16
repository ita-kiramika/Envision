import { describe, expect, it } from 'vitest';
import { canAddAnother } from './api';

describe('add another', () => {
  it('lets prints and editions go in more than once, one-of-a-kind pieces once', () => {
    expect(canAddAnother({ multiple: false }, 0)).toBe(true);
    expect(canAddAnother({ multiple: false }, 1)).toBe(false);
    expect(canAddAnother({ multiple: true }, 3)).toBe(true);
    expect(canAddAnother({}, 2)).toBe(true);
  });
});
