export interface Product {
  id: string;
  name: string;
  artist: string;
  /** Real height in inches. This is what drives on-screen size. */
  heightIn: number;
  widthIn?: number;
  depthIn?: number;
  /** The listing labels which number is the height, or Kiramika confirmed it. */
  sizeSure?: boolean;
  price?: string;
  /** Transparent cutout (webp/png), cropped tight to the piece. */
  cutout: string;
  /** Store photo margin around the piece, as fractions of the cutout: left, top, right, bottom. The app trims it. */
  inset?: [number, number, number, number];
  /** Small copy of the cutout (about 240 px) for the list of pieces. */
  thumb?: string;
  /** Cutout width / height, known before the image loads. */
  aspect?: number;
  url: string;
  /** 'object' stands on a surface (anchored at its base); 'wall' hangs (anchored at its centre). */
  kind?: 'object' | 'wall';
  /** Size line as written on the listing, e.g. "12 x 8 in". */
  sizeText?: string;
  /** Short plain-text description from the listing. */
  description?: string;
  /** Can be shown in a Thames Workshop floating frame (canvas or panel pieces; set in admin). */
  floatFrame?: boolean;
  /** Which frame Envision offers for this piece (set in admin): a Thames floating frame, or a picture frame and mat. */
  frameKind?: 'float' | 'frame';
  /** The frame and mat shown first when a customer taps Try it framed (set per piece). */
  framingDefault?: import('./pictureFrame').Framing;
  /** The artist's own price for the piece framed, where the listing sells it framed (Tatiana's prints). */
  framedPrice?: number;
  /** False for one-of-a-kind pieces: only one can be placed. True for prints, editions and made to order. */
  multiple?: boolean;
  /** Shop categories under All Products: Ceramics, Wall Art, Made to Order, NYC Pickup... */
  categories?: string[];
  /** Lowest price as a number, for sorting and the price filter. */
  priceNum?: number;
  /** When the piece was listed on the store, for sorting by newest. */
  listedAt?: string;
}

/** A measurement the customer drew on their photo: a vertical span of known real height. */
export interface Calibration {
  /** Image-pixel coords of the two ends of the line. y2 is the lower end (closest to the surface). */
  x1: number; y1: number;
  x2: number; y2: number;
  /** Real height in inches. 0 means the customer hasn't told us yet; such lines are ignored. */
  inches: number;
  /** What they measured, e.g. "Light switch cover". */
  label?: string;
}

export interface Placed {
  uid: string;
  productId: string;
  /** Image-pixel position of the piece's base centre. */
  x: number;
  y: number;
  /** Fine-tune, percent (-15..15). 0 = listed size. */
  nudge: number;
  /** Wall pieces: how far the wall turns away from the camera, degrees (+ = right side farther). */
  angle?: number;
  /** Wall pieces that offer it: shown in a floating frame of this wood. */
  frame?: import('./floatFrame').Wood;
  /** The frame's float in inches: the space between frame and piece. Unset means the default (1/8"). */
  float?: number;
  /** Wall pieces that offer it: shown in a picture frame, with or without a mat. */
  framing?: import('./pictureFrame').Framing;
}

export interface RoomPhoto {
  src: string; // object URL or data URL; never uploaded anywhere
  width: number;
  height: number;
}
