// What our photo server finds in a room photo, and the simple furniture people can add to the
// drawing. Plain data and maths only (no DOM), so it's easy to test.

/** One thing the server found, e.g. a sofa. Outlines are fractions (0..1) of the photo's size. */
export interface SceneObject {
  id: number;
  name: string;
  /** thing: furniture and decor. fixture: part of the room (window, door). rug. view: seen through a window. */
  kind: 'thing' | 'fixture' | 'rug' | 'view';
  rings: [number, number][][];
  box: [number, number, number, number];
  area: number;
  color: string;
  onFloor: boolean;
}

export interface RoomScene {
  width: number;
  height: number;
  /** The empty room (wall, floor, ceiling) as a picture, with everything else taken out. */
  shell: string;
  wall: string;
  floorColor: string | null;
  /** Where the wall meets the floor / ceiling, as fractions across the width. */
  floor: [number, number][] | null;
  ceiling: [number, number][] | null;
  objects: SceneObject[];
}

/** Things worth listing for tidying up: not the view through a window. */
export const listed = (s: RoomScene) => s.objects.filter((o) => o.kind !== 'view');

/** The y (in px of a w x h picture) of a line from the server at x px, or null. */
export function lineYAt(line: [number, number][] | null, x: number, w: number, h: number): number | null {
  if (!line?.length) return null;
  const fx = Math.min(1, Math.max(0, x / w));
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1];
    const [x1, y1] = line[i];
    if (fx <= x1 || i === line.length - 1) {
      const t = x1 > x0 ? Math.min(1, Math.max(0, (fx - x0) / (x1 - x0))) : 0;
      return (y0 + (y1 - y0) * t) * h;
    }
  }
  return line[line.length - 1][1] * h;
}

/** Where two walls meet, if the wall/floor line bends: x as a fraction of the width. */
export function cornerX(line: [number, number][] | null): number | null {
  if (!line || line.length < 5) return null;
  let best = 0, at = -1;
  for (let i = 1; i < line.length - 1; i++) {
    const a = (line[i][1] - line[i - 1][1]) / Math.max(1e-6, line[i][0] - line[i - 1][0]);
    const b = (line[i + 1][1] - line[i][1]) / Math.max(1e-6, line[i + 1][0] - line[i][0]);
    // a floor line bends downward on both sides of a corner (a < 0 then b > 0)
    if (a < -0.02 && b > 0.02 && b - a > best) {
      best = b - a;
      at = i;
    }
  }
  return at > 0 && best > 0.08 ? line[at][0] : null;
}

// ------------------------------------------------------------------- furniture people can add

export type FurnitureType = 'console' | 'side' | 'sideboard' | 'bookcase' | 'bench' | 'shelf';
export type Finish = 'oak' | 'white' | 'black';

export interface Furniture {
  uid: string;
  type: FurnitureType;
  finish: Finish;
  /** Image px: the middle of where it meets the floor (for the shelf, the floor below it). */
  x: number;
  y: number;
}

interface Part { x: number; w: number; bottom: number; top: number; tone?: 'dark' | 'light' }

export const FURNITURE: Record<FurnitureType, { name: string; size: string; w: number; h: number; parts: Part[]; tops: number[] }> = {
  console: {
    name: 'Console table',
    size: '48 in wide, 30 in tall',
    w: 48, h: 30,
    parts: [
      { x: -22.5, w: 1.75, bottom: 0, top: 28.5 }, { x: 20.75, w: 1.75, bottom: 0, top: 28.5 },
      { x: -22.5, w: 45, bottom: 25, top: 28.5, tone: 'dark' },
      { x: -24, w: 48, bottom: 28.5, top: 30 },
    ],
    tops: [30],
  },
  side: {
    name: 'Side table',
    size: '18 in wide, 24 in tall',
    w: 18, h: 24,
    parts: [
      { x: -8.5, w: 1.25, bottom: 0, top: 22.5 }, { x: 7.25, w: 1.25, bottom: 0, top: 22.5 },
      { x: -7.25, w: 14.5, bottom: 7, top: 8, tone: 'dark' },
      { x: -9, w: 18, bottom: 22.5, top: 24 },
    ],
    tops: [24],
  },
  sideboard: {
    name: 'Sideboard',
    size: '60 in wide, 32 in tall',
    w: 60, h: 32,
    parts: [
      { x: -27, w: 2, bottom: 0, top: 4 }, { x: 25, w: 2, bottom: 0, top: 4 },
      { x: -30, w: 15, bottom: 4, top: 30.5 }, { x: -15, w: 15, bottom: 4, top: 30.5 },
      { x: 0, w: 15, bottom: 4, top: 30.5 }, { x: 15, w: 15, bottom: 4, top: 30.5 },
      { x: -30, w: 60, bottom: 30.5, top: 32, tone: 'dark' },
    ],
    tops: [32],
  },
  bookcase: {
    name: 'Bookcase',
    size: '32 in wide, 72 in tall',
    w: 32, h: 72,
    parts: [
      { x: -15, w: 30, bottom: 2, top: 71, tone: 'dark' },
      { x: -16, w: 1, bottom: 0, top: 72 }, { x: 15, w: 1, bottom: 0, top: 72 },
      { x: -16, w: 32, bottom: 0, top: 2.5 },
      { x: -15, w: 30, bottom: 18, top: 19 }, { x: -15, w: 30, bottom: 35, top: 36 }, { x: -15, w: 30, bottom: 52, top: 53 },
      { x: -16, w: 32, bottom: 70.5, top: 72 },
    ],
    tops: [2.5, 19, 36, 53, 72],
  },
  bench: {
    name: 'Bench',
    size: '48 in wide, 18 in tall',
    w: 48, h: 18,
    parts: [
      { x: -21, w: 2, bottom: 0, top: 16 }, { x: 19, w: 2, bottom: 0, top: 16 },
      { x: -24, w: 48, bottom: 16, top: 18 },
    ],
    tops: [18],
  },
  shelf: {
    name: 'Floating shelf',
    size: '36 in wide, on the wall at 54 in',
    w: 36, h: 55.5,
    parts: [{ x: -18, w: 36, bottom: 54, top: 55.5 }],
    tops: [55.5],
  },
};

export const FURNITURE_ORDER: FurnitureType[] = ['console', 'sideboard', 'side', 'bookcase', 'bench', 'shelf'];

export const FINISHES: Record<Finish, { name: string; fill: string; dark: string; light: string; ink: string }> = {
  oak: { name: 'Oak', fill: '#c39a6b', dark: '#a87d50', light: '#d4b088', ink: '#6b4a2b' },
  white: { name: 'White', fill: '#f2eee7', dark: '#ddd6cb', light: '#faf8f4', ink: '#8f857a' },
  black: { name: 'Black', fill: '#3d3a37', dark: '#2a2826', light: '#55514d', ink: '#151413' },
};

/** Rectangles to draw for a piece of furniture, in image px, back to front. */
export function furnitureRects(f: Furniture, ppi: number) {
  const spec = FURNITURE[f.type];
  const fin = FINISHES[f.finish];
  return spec.parts.map((p) => ({
    x: f.x + p.x * ppi,
    y: f.y - p.top * ppi,
    w: p.w * ppi,
    h: (p.top - p.bottom) * ppi,
    fill: p.tone === 'dark' ? fin.dark : p.tone === 'light' ? fin.light : fin.fill,
    ink: fin.ink,
  }));
}

/** The box a piece of furniture takes up, in image px. */
export function furnitureBox(f: Furniture, ppi: number) {
  const spec = FURNITURE[f.type];
  const bottom = Math.min(...spec.parts.map((p) => p.bottom));
  return { x: f.x - (spec.w / 2) * ppi, y: f.y - spec.h * ppi, w: spec.w * ppi, h: (spec.h - bottom) * ppi };
}

/** Surfaces pieces can stand on: each top as a level line in image px. */
export function furnitureSurfaces(list: Furniture[], ppiFor: (x: number, y: number) => number) {
  return list.flatMap((f) => {
    const ppi = ppiFor(f.x, f.y);
    const spec = FURNITURE[f.type];
    const half = (spec.w / 2 - 1) * ppi;
    return spec.tops.map((t) => ({ x0: f.x - half, x1: f.x + half, y: f.y - t * ppi }));
  });
}

/** A rough scale when nothing has been measured: a wall about 8 ft from floor to ceiling. */
export function guessPpi(scene: RoomScene | null, x: number, w: number, h: number): number {
  const fl = scene && lineYAt(scene.floor, x, w, h);
  const ce = scene && lineYAt(scene.ceiling, x, w, h);
  if (fl != null && ce != null && fl - ce > h * 0.2) return (fl - ce) / 96;
  return h / 110;
}

/** A name for each thing that tells look-alikes apart, e.g. "Plant on the left", "Plant in the middle". */
/** Things too small to list on their own. */
export const SMALL = 0.002;

/**
 * The ids to take out, plus any small thing that sits on or touches one of them (a plant's pot,
 * a book on a table), so nothing is left floating when its neighbour goes.
 */
export function withRiders(objects: SceneObject[], ids: Iterable<number>): Set<number> {
  const out = new Set(ids);
  const gone = objects.filter((o) => out.has(o.id));
  for (const o of objects) {
    if (out.has(o.id) || o.area >= SMALL || (o.kind !== 'thing' && o.kind !== 'rug')) continue;
    const pad = 0.02;
    const touches = gone.some(
      (g) =>
        o.box[0] < g.box[2] + pad && o.box[2] > g.box[0] - pad && o.box[1] < g.box[3] + pad && o.box[3] > g.box[1] - pad,
    );
    if (touches) out.add(o.id);
  }
  return out;
}

export function thingLabels(objects: SceneObject[]): Map<number, string> {
  const out = new Map<number, string>();
  const byName = new Map<string, SceneObject[]>();
  for (const o of objects) byName.set(o.name, [...(byName.get(o.name) ?? []), o]);
  for (const [name, list] of byName) {
    if (list.length === 1) {
      out.set(list[0].id, name);
      continue;
    }
    const where = (o: SceneObject) => {
      const cx = (o.box[0] + o.box[2]) / 2;
      return cx < 0.36 ? 'on the left' : cx > 0.64 ? 'on the right' : 'in the middle';
    };
    const seen = new Map<string, number>();
    for (const o of [...list].sort((a, b) => a.box[0] + a.box[2] - (b.box[0] + b.box[2]))) {
      const w = where(o);
      const n = (seen.get(w) ?? 0) + 1;
      seen.set(w, n);
      const same = list.filter((x) => where(x) === w).length;
      out.set(o.id, `${name} ${w}${same > 1 ? ` (${n})` : ''}`);
    }
  }
  return out;
}

/** The surface a first tabletop piece should go on: the top closest to table height. */
export function mainTop(list: Furniture[], ppiFor: (x: number, y: number) => number) {
  const f = list.find((x) => x.type !== 'shelf') ?? list[0];
  if (!f) return null;
  const ppi = ppiFor(f.x, f.y);
  const tops = FURNITURE[f.type].tops;
  const t = tops.reduce((a, b) => (Math.abs(b - 32) < Math.abs(a - 32) ? b : a));
  return { x: f.x, y: f.y - t * ppi };
}
