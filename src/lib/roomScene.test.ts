import { describe, expect, it } from 'vitest';
import { cornerX, furnitureRects, furnitureSurfaces, guessPpi, lineYAt, mainTop, thingLabels, withRiders, type RoomScene, type SceneObject } from './roomScene';

const obj = (id: number, name: string, x0: number, x1: number): SceneObject => ({
  id, name, kind: 'thing', rings: [], box: [x0, 0.5, x1, 0.8], area: 0.02, color: '#888888', onFloor: true,
});

describe('room scene', () => {
  it('reads the wall/floor line at any x', () => {
    const line: [number, number][] = [[0, 0.8], [0.5, 0.6], [1, 0.7]];
    expect(lineYAt(line, 0, 1000, 500)).toBeCloseTo(400);
    expect(lineYAt(line, 250, 1000, 500)).toBeCloseTo(350);
    expect(lineYAt(line, 750, 1000, 500)).toBeCloseTo(325);
    expect(lineYAt(null, 10, 100, 100)).toBeNull();
  });

  it('finds the corner where the floor line bends', () => {
    // the floor line is highest at the far corner and drops toward both sides of the photo
    const corner = Array.from({ length: 33 }, (_, i) => [i / 32, 0.6 + Math.abs(i / 32 - 0.625) * 0.3] as [number, number]);
    expect(cornerX(corner)).toBeCloseTo(0.625, 2);
    expect(cornerX([[0, 0.7], [0.25, 0.7], [0.5, 0.7], [0.75, 0.7], [1, 0.7]])).toBeNull();
  });

  it('names look-alikes by where they are', () => {
    const l = thingLabels([obj(0, 'Plant', 0.05, 0.2), obj(1, 'Plant', 0.8, 0.95), obj(2, 'Sofa', 0.3, 0.7), obj(3, 'Plant', 0.1, 0.25)]);
    expect(l.get(2)).toBe('Sofa');
    expect(l.get(1)).toBe('Plant on the right');
    expect(new Set([l.get(0), l.get(3)])).toEqual(new Set(['Plant on the left (1)', 'Plant on the left (2)']));
  });

  it('draws furniture at its real size', () => {
    const f = { uid: 'a', type: 'console' as const, finish: 'oak' as const, x: 500, y: 800 };
    const rects = furnitureRects(f, 5);
    const top = Math.min(...rects.map((r) => r.y));
    expect(800 - top).toBeCloseTo(150); // 30 in tall at 5 px per inch
    expect(Math.max(...rects.map((r) => r.x + r.w)) - Math.min(...rects.map((r) => r.x))).toBeCloseTo(240); // 48 in wide
    const tops = furnitureSurfaces([f], () => 5);
    expect(tops).toHaveLength(1);
    expect(tops[0].y).toBeCloseTo(650);
  });

  it('puts the first piece on the top nearest table height', () => {
    const bookcase = { uid: 'b', type: 'bookcase' as const, finish: 'white' as const, x: 300, y: 900 };
    expect(mainTop([bookcase], () => 10)).toEqual({ x: 300, y: 900 - 36 * 10 });
    expect(mainTop([], () => 10)).toBeNull();
  });

  it('guesses a scale from the wall height when nothing is measured', () => {
    const s = { floor: [[0, 0.9], [1, 0.9]], ceiling: [[0, 0.1], [1, 0.1]] } as unknown as RoomScene;
    expect(guessPpi(s, 500, 1000, 960)).toBeCloseTo((0.8 * 960) / 96);
    expect(guessPpi(null, 0, 1000, 1100)).toBeCloseTo(10);
  });
});

describe('withRiders', () => {
  const small = (id: number, box: [number, number, number, number], area: number, kind: SceneObject['kind'] = 'thing') =>
    ({ id, name: 'x', kind, rings: [], box, area, color: '#000', onFloor: true }) as SceneObject;
  it('takes a small thing out with the thing it touches, and leaves others', () => {
    const plant = small(1, [0.4, 0.1, 0.6, 0.5], 0.05);
    const pot = small(2, [0.48, 0.5, 0.53, 0.56], 0.001);
    const cup = small(3, [0.9, 0.9, 0.92, 0.92], 0.0005);
    const window = small(4, [0.55, 0.0, 0.7, 0.3], 0.001, 'fixture');
    const out = withRiders([plant, pot, cup, window], [1]);
    expect([...out].sort()).toEqual([1, 2]);
  });
});

