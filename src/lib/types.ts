export interface Product {
  id: string;
  name: string;
  artist: string;
  /** Real height in inches. This is what drives on-screen size. */
  heightIn: number;
  widthIn?: number;
  depthIn?: number;
  price?: string;
  /** Transparent cutout (webp/png), cropped tight to the piece. */
  cutout: string;
  url: string;
  /** 'object' stands on a surface (anchored at its base); 'wall' hangs (anchored at its centre). */
  kind?: 'object' | 'wall';
}

/** A measurement the customer drew on their photo: a vertical span of known real height. */
export interface Calibration {
  /** Image-pixel coords of the two ends of the line. y2 is the lower end (closest to the surface). */
  x1: number; y1: number;
  x2: number; y2: number;
  inches: number;
}

export interface Placed {
  uid: string;
  productId: string;
  /** Image-pixel position of the piece's base centre. */
  x: number;
  y: number;
  /** Fine-tune, percent (-15..15). 0 = listed size. */
  nudge: number;
}

export interface RoomPhoto {
  src: string; // object URL or data URL; never uploaded anywhere
  width: number;
  height: number;
}
