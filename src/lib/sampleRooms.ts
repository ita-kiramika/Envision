import type { Calibration, RoomPhoto } from './types';

/**
 * Sample rooms for people who don't have a photo to hand. Each is a flat, straight-on drawing
 * at a known scale (pixels per inch), so pieces show at their true size with no Measure step.
 * Everything a piece can sit on or hang above is in the same plane as the back wall, which is
 * what keeps one scale right everywhere in the picture.
 */
export type RoomType = 'kitchen' | 'living' | 'bedroom';

export interface SampleRoom {
  id: string;
  type: RoomType;
  /** What this view shows, e.g. "Sofa wall". */
  view: string;
  svg: string;
  cals: Calibration[];
  /** Where the first wall piece and the first tabletop piece go, in picture pixels. */
  spots: { wall: Spot; surface: Spot };
}

export interface Spot { x: number; y: number }

export const ROOM_TYPES: { id: RoomType; label: string }[] = [
  { id: 'living', label: 'Living room' },
  { id: 'kitchen', label: 'Kitchen' },
  { id: 'bedroom', label: 'Bedroom' },
];

const W = 1500;
const H = 1000;

/** Drawing helpers in inches: x from the left edge, heights up from the floor. */
function scene(ppi: number, floorY: number) {
  const X = (inches: number) => +(inches * ppi).toFixed(1);
  const Y = (inches: number) => +(floorY - inches * ppi).toFixed(1);
  /** A box from x (in), width (in), bottom and top (in above the floor). */
  const box = (x: number, w: number, bottom: number, top: number, fill: string, extra = '') =>
    `<rect x="${X(x)}" y="${Y(top)}" width="${X(w)}" height="${+((top - bottom) * ppi).toFixed(1)}" fill="${fill}" ${extra}/>`;
  /** A measurement the drawing already knows, from `bottom` to `top` inches at x. */
  const cal = (x: number, bottom: number, top: number, label: string): Calibration => ({
    x1: X(x), y1: Y(top), x2: X(x), y2: Y(bottom), inches: top - bottom, label,
  });
  /** A point x inches from the left, h inches above the floor. */
  const at = (x: number, h: number): Spot => ({ x: X(x), y: Y(h) });
  return { X, Y, box, cal, at, ppi, floorY };
}

const defs = `<defs>
  <linearGradient id="wallLight" x1="0" y1="0" x2="1" y2="0.3"><stop offset="0" stop-color="#fff" stop-opacity="0.18"/><stop offset="1" stop-color="#000" stop-opacity="0.05"/></linearGradient>
  <linearGradient id="floorFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.12"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
  <filter id="soft" x="-20%" y="-20%" width="140%" height="160%"><feGaussianBlur stdDeviation="6"/></filter>
</defs>`;

const svgDoc = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${defs}${body}</svg>`;

/** Wall, baseboard and a wood floor below floorY. */
function room(s: ReturnType<typeof scene>, wall: string, floor: string, plank = '#00000014') {
  const planks = Array.from({ length: 6 }, (_, i) => {
    const y = s.floorY + 8 + i * i * 6 + i * 10;
    return y < H ? `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${plank}" stroke-width="2"/>` : '';
  }).join('');
  return `<rect width="${W}" height="${H}" fill="${wall}"/><rect width="${W}" height="${s.floorY}" fill="url(#wallLight)"/>
    <rect y="${s.floorY}" width="${W}" height="${H - s.floorY}" fill="${floor}"/>${planks}
    <rect y="${s.floorY}" width="${W}" height="${H - s.floorY}" fill="url(#floorFade)"/>
    ${s.box(0, W / s.ppi, 0, 4.5, '#f7f3ec')}<rect x="0" y="${s.Y(4.5)}" width="${W}" height="2" fill="#0000000f"/>`;
}

/** A soft shadow under something standing on the floor or a surface. */
const shadow = (s: ReturnType<typeof scene>, x: number, w: number, at: number, opacity = 0.22) =>
  `<ellipse cx="${s.X(x + w / 2)}" cy="${s.Y(at) - 2}" rx="${s.X(w) / 2}" ry="${Math.max(4, s.ppi * 0.9)}" fill="#000" opacity="${opacity}" filter="url(#soft)"/>`;

/** A plant in a plain pot, standing at `at` inches. */
function plant(s: ReturnType<typeof scene>, x: number, at: number, pot: number, leaves = '#5f7a4a') {
  const cx = s.X(x + pot / 2), top = s.Y(at + pot * 0.95);
  const leaf = (dx: number, dy: number, r: number, rot: number) =>
    `<ellipse cx="${cx + dx * s.ppi}" cy="${top - dy * s.ppi}" rx="${r * s.ppi}" ry="${r * 0.42 * s.ppi}" transform="rotate(${rot} ${cx + dx * s.ppi} ${top - dy * s.ppi})" fill="${leaves}"/>`;
  return `${shadow(s, x, pot, at, 0.18)}
    ${leaf(-3, 6, 5, -35)}${leaf(3, 7, 5, 30)}${leaf(0, 11, 5, -80)}${leaf(-5, 12, 4.5, -55)}${leaf(5, 12, 4.5, 50)}${leaf(0, 4, 4, 5)}
    <path d="M${s.X(x)} ${s.Y(at + pot)} h${s.X(pot)} l${-s.X(pot * 0.12)} ${s.X(pot)} h${-s.X(pot * 0.76)} z" fill="#d9cfc0"/>
    <rect x="${s.X(x) - 2}" y="${s.Y(at + pot) - 4}" width="${s.X(pot) + 4}" height="${s.ppi * 1.2}" rx="3" fill="#cfc4b4"/>`;
}

/** A table lamp standing at `at` inches: base, then a shade. */
function lamp(s: ReturnType<typeof scene>, x: number, at: number, base = '#c9b79c', shade = '#f3ecdf') {
  const cx = s.X(x);
  const b = s.ppi;
  return `<ellipse cx="${cx}" cy="${s.Y(at + 4)}" rx="${3.2 * b}" ry="${4 * b}" fill="${base}"/>
    <rect x="${cx - 0.4 * b}" y="${s.Y(at + 14)}" width="${0.8 * b}" height="${6 * b}" fill="#8a7a64"/>
    <path d="M${cx - 4 * b} ${s.Y(at + 14)} h${8 * b} l${-1.6 * b} ${-8 * b} h${-4.8 * b} z" fill="${shade}" stroke="#00000012"/>
    <ellipse cx="${cx}" cy="${s.Y(at + 14)}" rx="${10 * b}" ry="${5 * b}" fill="#fff6dc" opacity="0.18" filter="url(#soft)"/>`;
}

/** A window with a sill, left edge x, sill at `sill` inches, `w` by `h` inches. */
function windowAt(s: ReturnType<typeof scene>, x: number, sill: number, w: number, h: number) {
  const f = 2;
  return `${s.box(x - 1, w + 2, sill - 1.5, sill + h + 1, '#f8f5ef')}
    ${s.box(x + f, w - 2 * f, sill + f, sill + h - f, '#cfdde3')}
    <rect x="${s.X(x + f)}" y="${s.Y(sill + h - f)}" width="${s.X(w - 2 * f)}" height="${s.X(h - 2 * f)}" fill="url(#wallLight)"/>
    ${s.box(x + w / 2 - 0.6, 1.2, sill + f, sill + h - f, '#f8f5ef')}
    ${s.box(x + f, w - 2 * f, sill + h / 2 - 0.6, sill + h / 2 + 0.6, '#f8f5ef')}
    ${s.box(x - 2.5, w + 5, sill - 1.5, sill, '#eee8dd')}`;
}

function livingSofa(): SampleRoom {
  const s = scene(10, 860);
  const body = [
    room(s, '#e9e2d6', '#b88d63'),
    windowAt(s, 6, 36, 30, 46),
    // Sofa, 84 in wide, back 34 in, arms 25 in, seat 18 in.
    shadow(s, 33, 84, 0, 0.3),
    s.box(36, 3, 0, 4, '#5b4632'), s.box(111, 3, 0, 4, '#5b4632'),
    s.box(41, 74, 16, 34, '#7d8b78', 'rx="18"'),
    s.box(33, 84, 4, 17, '#73826e', 'rx="10"'),
    s.box(41, 36.5, 15, 20, '#8a9885', 'rx="8"'), s.box(78.5, 36.5, 15, 20, '#8a9885', 'rx="8"'),
    s.box(33, 9, 4, 25, '#6d7c69', 'rx="16"'), s.box(108, 9, 4, 25, '#6d7c69', 'rx="16"'),
    s.box(45, 14, 19.5, 31, '#d8c3a0', 'rx="14" transform="rotate(-8 520 640)"'),
    s.box(92, 14, 19.5, 31, '#c88f63', 'rx="14" transform="rotate(7 990 640)"'),
    // Side table, 20 in wide, 24 in tall, where tabletop pieces can stand.
    shadow(s, 123, 20, 0, 0.2),
    s.box(124.5, 1.4, 0, 22.5, '#6b5440'), s.box(140.1, 1.4, 0, 22.5, '#6b5440'),
    s.box(123, 20, 22.5, 24, '#8a6a4f'),
    s.box(125, 16, 6, 7, '#6b5440'),
    plant(s, 2, 0, 12),
  ].join('');
  return {
    id: 'living-sofa', type: 'living', view: 'Sofa wall', svg: svgDoc(body),
    spots: { wall: s.at(75, 52), surface: s.at(133, 24) },
    cals: [s.cal(126, 0, 24, 'Side table (floor to top)'), s.cal(60, 0, 34, 'Sofa back (floor to top)')],
  };
}

function livingConsole(): SampleRoom {
  const s = scene(12, 900);
  const body = [
    room(s, '#e4ddd2', '#a98059'),
    // Floating shelves, 36 in wide, at 52 and 66 in.
    s.box(76, 30, 50.6, 52, '#9b7656'), `<rect x="${s.X(76)}" y="${s.Y(50.6)}" width="${s.X(30)}" height="10" fill="#0000001a" filter="url(#soft)"/>`,
    s.box(76, 30, 64.6, 66, '#9b7656'), `<rect x="${s.X(76)}" y="${s.Y(64.6)}" width="${s.X(30)}" height="10" fill="#0000001a" filter="url(#soft)"/>`,
    // Console table, 54 in wide, 30 in tall, with a lower shelf.
    shadow(s, 14, 54, 0, 0.26),
    s.box(15, 1.6, 0, 28.5, '#4f3d2e'), s.box(65.4, 1.6, 0, 28.5, '#4f3d2e'),
    s.box(15, 52, 7, 8, '#5e4a38'),
    s.box(14, 54, 28.5, 30, '#6c5542'),
    // Baskets on the lower shelf.
    s.box(20, 14, 8, 16, '#c8ae86', 'rx="3"'), s.box(37, 14, 8, 16, '#bda27a', 'rx="3"'),
    plant(s, 108, 0, 14, '#55704a'),
  ].join('');
  return {
    id: 'living-console', type: 'living', view: 'Console and shelves', svg: svgDoc(body),
    spots: { wall: s.at(41, 50), surface: s.at(41, 30) },
    cals: [s.cal(18, 0, 30, 'Console table (floor to top)'), s.cal(80, 0, 52, 'Shelf (floor to top)')],
  };
}

function kitchenCounter(): SampleRoom {
  const s = scene(9, 940);
  const tiles = (() => {
    let out = '';
    for (let yIn = 36; yIn < 54; yIn += 3) for (let xIn = 0; xIn < W / s.ppi; xIn += 6) {
      const off = ((yIn - 36) / 3) % 2 ? 3 : 0;
      out += `<rect x="${s.X(xIn - off) + 1}" y="${s.Y(yIn + 3) + 1}" width="${s.X(6) - 2}" height="${s.X(3) - 2}" fill="#f1efe9"/>`;
    }
    return `${s.box(0, W / s.ppi, 36, 54, '#d6d2c8')}${out}`;
  })();
  const doors = Array.from({ length: 8 }, (_, i) => s.box(2 + i * 22, 20.5, 5, 33, '#6f8a86', 'rx="3"') + s.box(11 + i * 22, 3, 28, 28.6, '#d8cbb2', 'rx="2"')).join('');
  const body = [
    room(s, '#efe9df', '#b99572'),
    tiles,
    // Base cabinets and counter, 36 in.
    s.box(0, W / s.ppi, 0, 4, '#3c3a36'),
    s.box(0, W / s.ppi, 4, 34.5, '#7e9792'),
    doors,
    s.box(0, W / s.ppi, 34.5, 36, '#e9e4da'),
    `<rect x="0" y="${s.Y(34.5)}" width="${W}" height="3" fill="#0000001c"/>`,
    // Open shelves at 56 and 70 in.
    s.box(84, 52, 54.8, 56, '#a98563'), `<rect x="${s.X(84)}" y="${s.Y(54.8)}" width="${s.X(52)}" height="9" fill="#0000001a" filter="url(#soft)"/>`,
    s.box(84, 52, 68.8, 70, '#a98563'), `<rect x="${s.X(84)}" y="${s.Y(68.8)}" width="${s.X(52)}" height="9" fill="#0000001a" filter="url(#soft)"/>`,
    // Upper cabinet on the left.
    s.box(0, 40, 54, 90, '#7e9792'), s.box(1.5, 18, 55.5, 88.5, '#86a09b', 'rx="3"'), s.box(20.5, 18, 55.5, 88.5, '#86a09b', 'rx="3"'),
    // A cutting board and a kettle on the counter.
    s.box(46, 12, 36, 52, '#b98d5c', 'rx="10"'),
    `<path d="M${s.X(146)} ${s.Y(36)} h${s.X(9)} l${-s.X(1)} ${-s.X(8)} h${-s.X(7)} z" fill="#3e3e3e"/>`,
  ].join('');
  return {
    id: 'kitchen-counter', type: 'kitchen', view: 'Counter and open shelves', svg: svgDoc(body),
    spots: { wall: s.at(62, 70), surface: s.at(70, 36) },
    cals: [s.cal(62, 0, 36, 'Kitchen counter (floor to top)'), s.cal(88, 0, 56, 'Shelf (floor to top)')],
  };
}

function kitchenSideboard(): SampleRoom {
  const s = scene(10, 880);
  const pendant = `<line x1="${s.X(75)}" y1="0" x2="${s.X(75)}" y2="${s.Y(74)}" stroke="#3a3a3a" stroke-width="2"/>
    <path d="M${s.X(68)} ${s.Y(66)} q${s.X(7)} ${-s.X(10)} ${s.X(14)} 0 z" fill="#2f3b39"/>
    <ellipse cx="${s.X(75)}" cy="${s.Y(64)}" rx="${s.X(9)}" ry="${s.X(5)}" fill="#fff4cf" opacity="0.25" filter="url(#soft)"/>`;
  const body = [
    room(s, '#efe4d4', '#a17a55'),
    // Board-and-batten wainscot to 40 in.
    s.box(0, W / s.ppi, 4.5, 40, '#f4eee4'),
    ...Array.from({ length: 19 }, (_, i) => s.box(i * 8, 0.8, 4.5, 39, '#e6ddd0')),
    s.box(0, W / s.ppi, 39, 40.5, '#eae2d5'),
    // Sideboard, 66 in wide, 34 in tall.
    shadow(s, 42, 66, 0, 0.28),
    s.box(44, 2, 0, 6, '#3d2f24'), s.box(104, 2, 0, 6, '#3d2f24'),
    s.box(42, 66, 6, 32.5, '#7b5a3f'),
    s.box(43.5, 20, 8, 31, '#86664a', 'rx="2"'), s.box(65, 20, 8, 31, '#86664a', 'rx="2"'), s.box(86.5, 20, 8, 31, '#86664a', 'rx="2"'),
    s.box(41, 68, 32.5, 34, '#6a4c34'),
    pendant,
    windowAt(s, 118, 42, 26, 40),
  ].join('');
  return {
    id: 'kitchen-sideboard', type: 'kitchen', view: 'Dining sideboard', svg: svgDoc(body),
    spots: { wall: s.at(75, 52), surface: s.at(92, 34) },
    cals: [s.cal(46, 0, 34, 'Sideboard (floor to top)'), s.cal(20, 0, 40.5, 'Wainscot (floor to top)')],
  };
}

function bedroomBed(): SampleRoom {
  const s = scene(9, 900);
  const body = [
    room(s, '#e7e3dc', '#b28b66'),
    `<g transform="translate(${s.X(5)} 0)">`,
    // Queen bed: headboard 64 in wide, 50 in tall; mattress top 25 in.
    shadow(s, 46, 64, 0, 0.3),
    s.box(48, 60, 0, 50, '#b59d83', 'rx="10"'),
    s.box(50, 56, 4, 25, '#f6f3ee', 'rx="6"'),
    s.box(48, 62, 4, 20, '#9fb0bd', 'rx="6"'),
    s.box(52, 22, 24, 32, '#fbfaf7', 'rx="12"'), s.box(82, 22, 24, 32, '#fbfaf7', 'rx="12"'),
    s.box(60, 18, 23, 30, '#d3b08c', 'rx="10"'),
    // Nightstands, 22 in wide, 24 in tall, with lamps.
    shadow(s, 18, 22, 0, 0.2), shadow(s, 122, 22, 0, 0.2),
    s.box(18, 22, 3, 24, '#8a6b52'), s.box(19.5, 19, 13, 22, '#957659', 'rx="2"'), s.box(28, 3, 17, 17.6, '#d8cbb2'),
    s.box(122, 22, 3, 24, '#8a6b52'), s.box(123.5, 19, 13, 22, '#957659', 'rx="2"'), s.box(132, 3, 17, 17.6, '#d8cbb2'),
    s.box(19, 1.5, 0, 3, '#5e4836'), s.box(37.5, 1.5, 0, 3, '#5e4836'), s.box(123, 1.5, 0, 3, '#5e4836'), s.box(141.5, 1.5, 0, 3, '#5e4836'),
    lamp(s, 25, 24), lamp(s, 137, 24),
    '</g>',
  ].join('');
  return {
    id: 'bedroom-bed', type: 'bedroom', view: 'Bed wall', svg: svgDoc(body),
    spots: { wall: s.at(83, 64), surface: s.at(39, 24) },
    cals: [s.cal(40, 0, 24, 'Nightstand (floor to top)'), s.cal(83, 0, 50, 'Headboard (floor to top)')],
  };
}

function bedroomDresser(): SampleRoom {
  const s = scene(12, 900);
  const drawers = [0, 1, 2].map((i) => {
    const b = 4 + i * 9.5;
    return s.box(36, 26, b + 1, b + 9, '#c4ab8e', 'rx="2"') + s.box(64, 26, b + 1, b + 9, '#c4ab8e', 'rx="2"') +
      s.box(47, 4, b + 4.6, b + 5.2, '#7a6a55') + s.box(75, 4, b + 4.6, b + 5.2, '#7a6a55');
  }).join('');
  const body = [
    room(s, '#dfe3df', '#b69170'),
    // Dresser, 58 in wide, 33 in tall.
    shadow(s, 34, 58, 0, 0.26),
    s.box(36, 2, 0, 4, '#6d5a46'), s.box(88, 2, 0, 4, '#6d5a46'),
    s.box(34, 58, 4, 31.5, '#b89d80'),
    drawers,
    s.box(33.5, 59, 31.5, 33, '#a88d70'),
    // A plant at the side and a woven basket.
    plant(s, 104, 0, 14, '#5b7650'),
    s.box(4, 16, 0, 13, '#c6a879', 'rx="4"'), s.box(4, 16, 11, 13, '#b4966a', 'rx="2"'),
  ].join('');
  return {
    id: 'bedroom-dresser', type: 'bedroom', view: 'Dresser', svg: svgDoc(body),
    spots: { wall: s.at(63, 52), surface: s.at(74, 33) },
    cals: [s.cal(40, 0, 33, 'Dresser (floor to top)'), s.cal(12, 0, 13, 'Basket (floor to top)')],
  };
}

export const SAMPLE_ROOMS: SampleRoom[] = [livingSofa(), livingConsole(), kitchenCounter(), kitchenSideboard(), bedroomBed(), bedroomDresser()];

/** The drawing as a picture an <img> can show (small previews). */
export const sampleUrl = (r: SampleRoom) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.svg)}`;

/** Turns a sample room into a room photo the planner works on, like an uploaded photo. */
export async function sampleToPhoto(r: SampleRoom): Promise<RoomPhoto> {
  const img = new Image();
  img.decoding = 'async';
  img.src = sampleUrl(r);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  c.getContext('2d')!.drawImage(img, 0, 0, W, H);
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('draw'))), 'image/jpeg', 0.92));
  return { src: URL.createObjectURL(blob), width: W, height: H };
}
