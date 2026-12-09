import { describe, expect, it } from 'vitest';
import { SAMPLE_ROOMS, ROOM_TYPES } from './sampleRooms';

describe('sample rooms', () => {
  it('has at least two views of each room', () => {
    for (const t of ROOM_TYPES) expect(SAMPLE_ROOMS.filter((r) => r.type === t.id).length).toBeGreaterThanOrEqual(2);
  });

  it('measures every room at one scale, so sizes are true everywhere', () => {
    for (const r of SAMPLE_ROOMS) {
      expect(r.cals.length).toBeGreaterThanOrEqual(2);
      const ppi = r.cals.map((c) => Math.hypot(c.x2 - c.x1, c.y2 - c.y1) / c.inches);
      for (const p of ppi) expect(p).toBeCloseTo(ppi[0], 1);
      // Every measurement stands on the floor line, which is the same for all of them.
      expect(new Set(r.cals.map((c) => Math.max(c.y1, c.y2))).size).toBe(1);
      for (const c of r.cals) expect(c.label).toBeTruthy();
    }
  });

  it('puts the first pieces inside the picture', () => {
    for (const r of SAMPLE_ROOMS)
      for (const s of [r.spots.wall, r.spots.surface]) {
        expect(s.x).toBeGreaterThan(0);
        expect(s.x).toBeLessThan(1500);
        expect(s.y).toBeGreaterThan(0);
        expect(s.y).toBeLessThan(1000);
      }
  });
});
