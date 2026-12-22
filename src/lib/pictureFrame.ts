import type { Placed, Product } from './types';
import { canvasInches, pieceInches, dims, num } from './floatFrame';

/**
 * Picture frames and mats for prints. There's no framing partner for these yet, so Envision only
 * shows the look; framing is recommended and arranged during a live consult, with no price shown.
 */
export type Finish = 'silver' | 'gold' | 'white' | 'natural' | 'black';
export type MatId = 'bright' | 'soft' | 'warm' | 'ivory';

/** kind sets how the face is drawn: metal gets a shine line, wood gets grain, paint is plain. */
export const FINISHES: { id: Finish; name: string; kind: 'metal' | 'wood' | 'paint'; face: string; light: string; dark: string; edge: string }[] = [
  { id: 'black', name: 'Black', kind: 'paint', face: '#1e1e1e', light: '#5a5a5a', dark: '#000000', edge: '#000000' },
  { id: 'white', name: 'White', kind: 'paint', face: '#f2f1ed', light: '#ffffff', dark: '#c9c6be', edge: '#b4b0a7' },
  { id: 'natural', name: 'Natural wood', kind: 'wood', face: '#cfa772', light: '#ecd2a6', dark: '#9a7344', edge: '#8c683d' },
  { id: 'silver', name: 'Silver', kind: 'metal', face: '#bfc2c5', light: '#f4f5f6', dark: '#7f8387', edge: '#666a6e' },
  { id: 'gold', name: 'Gold', kind: 'metal', face: '#c39a48', light: '#f2d98f', dark: '#856321', edge: '#694d18' },
];

export const MATS: { id: MatId; name: string; color: string }[] = [
  { id: 'bright', name: 'Bright white', color: '#fbfbf9' },
  { id: 'soft', name: 'Soft white', color: '#f4f1e9' },
  { id: 'warm', name: 'Warm white', color: '#eee7d7' },
  { id: 'ivory', name: 'Ivory', color: '#e8dec6' },
];

/** How wide the frame's face looks from the front, in inches. */
export const MOULDING_IN = 0.875;
/** Mat width choices, in inches on each side. 0 means no mat. */
export const MAT_MIN = 1;
export const MAT_MAX = 4;
export const MAT_STEP = 0.5;
/** A floated piece can sit closer to the frame than a mat allows. */
export const FLOAT_MIN = 0.5;

/**
 * mat is the board shade (null means no mat and no float). With float on, there is no mat: the piece
 * sits on a backing board of that shade, raised off it, so it casts a soft shadow, and matIn is the
 * space between the frame's inner edge and the piece.
 */
export interface Framing {
  finish: Finish;
  mat: MatId | null;
  matIn: number;
  float?: boolean;
  /** Mat on the top and bottom when it differs from the sides, so a piece's framed size can match a listing (Tatiana's prints, Dec 22). */
  matInY?: number;
}
export const DEFAULT_FRAMING: Framing = { finish: 'black', mat: 'soft', matIn: 2 };

export const finishLook = (id: Finish) => FINISHES.find((f) => f.id === id) ?? FINISHES[0];
export const matLook = (id: MatId) => MATS.find((m) => m.id === id) ?? MATS[0];

/** Whether this piece offers a frame and mat (set per piece in admin). */
export function canFrame(p: Product | undefined): boolean {
  return !!p && p.frameKind === 'frame' && p.kind === 'wall';
}

/** Inches the mat and frame add across (left plus right). */
export const framingAdd = (f: Framing) => 2 * ((f.mat ? f.matIn : 0) + MOULDING_IN);
/** Inches the mat and frame add across and down. */
export const framingAddWH = (f: Framing) => ({ w: framingAdd(f), h: 2 * ((f.mat ? (f.matInY ?? f.matIn) : 0) + MOULDING_IN) });
const uneven = (f: Framing) => !!f.mat && f.matInY != null && f.matInY !== f.matIn;

/** "Black frame with a 2" soft white mat" */
export function framingLabel(f: Framing) {
  const fin = finishLook(f.finish).name;
  const frame = f.finish === 'natural' ? 'natural wood frame' : `${fin.toLowerCase()} frame`;
  const head = frame[0].toUpperCase() + frame.slice(1);
  if (!f.mat) return `${head}, no mat`;
  const shade = matLook(f.mat).name.toLowerCase();
  if (uneven(f)) return f.float ? `${head}, piece floated on ${shade}` : `${head} with a ${shade} mat`;
  return f.float ? `${head}, piece floated ${num(f.matIn)}" from the frame on ${shade}` : `${head} with a ${num(f.matIn)}" ${shade} mat`;
}

/** "Adds about 5 3/4" each way: 16 x 12" becomes about 21 3/4 x 17 3/4"" */
export function framingWords(p: Product, aspect: number | undefined, f: Framing) {
  const s = canvasInches(p, aspect);
  if (uneven(f)) {
    // Sized to match a listed framed size, so use the drawn size, as the frame on the photo does.
    const d = framingAddWH(f);
    const q = pieceInches(p, aspect);
    return `Framed size about ${dims({ w: q.w + d.w, h: q.h + d.h })}`;
  }
  const a = framingAdd(f);
  return `Adds about ${num(a)}" each way: ${dims(s)} becomes about ${dims({ w: s.w + a, h: s.h + a })}`;
}

/** The framing on a placed piece, if it has one. */
export function placedFraming(pl: Placed, p: Product | undefined): Framing | null {
  return pl.framing && canFrame(p) ? pl.framing : null;
}
