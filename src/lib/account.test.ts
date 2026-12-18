import { describe, expect, it } from 'vitest';
import { plan } from './account';

const r = (id: string, updated_ms: number, deleted = false) => ({ id, updated_ms, deleted });

describe('room sync plan', () => {
  it('sends rooms the account does not have and brings down ones this device lacks', () => {
    expect(plan([{ id: 'a', changedAt: 5 }], [r('b', 3)])).toEqual({ push: ['a'], pull: ['b'], drop: [] });
  });
  it('keeps the newer copy', () => {
    expect(plan([{ id: 'a', changedAt: 5 }, { id: 'b', changedAt: 5 }, { id: 'c', changedAt: 5 }], [r('a', 9), r('b', 2), r('c', 5)])).toEqual({
      push: ['b'],
      pull: ['a'],
      drop: [],
    });
  });
  it('deletes a room deleted on another device, unless this copy changed after', () => {
    expect(plan([{ id: 'a', changedAt: 5 }, { id: 'b', changedAt: 9 }], [r('a', 7, true), r('b', 7, true)])).toEqual({ push: ['b'], pull: [], drop: ['a'] });
    expect(plan([], [r('a', 7, true)])).toEqual({ push: [], pull: [], drop: [] });
  });
  it('skips ids that are not safe folder names', () => {
    expect(plan([{ id: '../x', changedAt: 1 }], [r('a/b', 1)])).toEqual({ push: [], pull: [], drop: [] });
  });
});
