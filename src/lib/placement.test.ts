import { describe, expect, it } from 'vitest';
import { boxAt, findSpot, pickSurface, snapToLine, surfaceLines } from './placement';

const room = { width: 1000, height: 800 };

describe('findSpot', () => {
  it('uses the spot asked for when it is free', () => {
    expect(findSpot({ w: 100, h: 120 }, false, { x: 400, y: 500 }, [], room)).toEqual({ x: 400, y: 500 });
  });
  it('moves a tabletop piece along its surface, clear of the one already there', () => {
    const taken = [boxAt(400, 500, 100, 120, false)];
    const s = findSpot({ w: 80, h: 100 }, false, { x: 400, y: 500 }, taken, room);
    expect(s.y).toBe(500);
    expect(Math.abs(s.x - 400)).toBeGreaterThanOrEqual(90 + 6);
  });
  it('puts a wall piece in the next row up when its row is full', () => {
    const taken = [boxAt(500, 300, 1000, 200, true)]; // one very wide piece fills the row
    const s = findSpot({ w: 100, h: 150 }, true, { x: 500, y: 300 }, taken, room);
    expect(s.y).toBeLessThan(300 - 150);
  });
  it('gives up gracefully when nothing fits', () => {
    const taken = [{ x: 0, y: 0, w: 1000, h: 800 }];
    expect(findSpot({ w: 100, h: 100 }, false, { x: 300, y: 400 }, taken, room)).toEqual({ x: 300, y: 400 });
  });
  it('keeps pieces on the photo', () => {
    const s = findSpot({ w: 200, h: 100 }, false, { x: 20, y: 400 }, [], room);
    expect(s.x).toBeGreaterThanOrEqual(100);
  });
});

describe('surfaceLines', () => {
  // 100 x 80 grey photo of a 1000 x 800 room: light wall, dark table from row 50 down.
  const gw = 100, gh = 80;
  const g = new Uint8ClampedArray(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) g[y * gw + x] = y < 50 ? 210 : 90;
  // A small dark frame on the wall (rows 15 to 25, columns 45 to 55): not a surface.
  for (let y = 15; y < 25; y++) for (let x = 45; x < 55; x++) g[y * gw + x] = 40;

  it('finds the table top', () => {
    const lines = surfaceLines(g, gw, gh, room, 500, 300);
    expect(lines.length).toBeGreaterThan(0);
    expect(Math.abs(lines[0].y - 500)).toBeLessThanOrEqual(10);
  });
  it('ignores a frame that only covers part of the band', () => {
    const lines = surfaceLines(g, gw, gh, room, 500, 300);
    expect(lines.some((l) => l.y > 140 && l.y < 260)).toBe(false);
  });
  it('picks the table top over the floor line below it', () => {
    expect(pickSurface([{ y: 650, strength: 40 }, { y: 480, strength: 25 }, { y: 300, strength: 5 }])).toBe(480);
    expect(pickSurface([])).toBeNull();
  });
  it('snaps only when close', () => {
    expect(snapToLine(480, [500], 30)).toBe(500);
    expect(snapToLine(400, [500], 30)).toBe(400);
  });
});
