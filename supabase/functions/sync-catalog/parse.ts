// Reads a piece's size and type from a store listing.
// Shared by the sync function (Deno) and the web app tests (Vitest). No imports.

export type Kind = 'object' | 'wall';
export type DimsStatus = 'labeled' | 'guess' | 'missing';

export interface ParsedDims {
  heightIn: number | null;
  widthIn: number | null;
  /** Third number, when the listing gives one (depth, or thickness for wall pieces). */
  depthIn?: number | null;
  status: DimsStatus;
}

/** Pulls the "Dimensions: ..." text out of a plain-text description. */
export function extractDimsText(description: string): string | null {
  const d = description.replace(/\s+/g, ' ');
  const m = d.match(
    /Dimensions?\s*(?:\((?:in|inches)\.?\))?\s*:\s*(.{1,220}?)(?=\s(?:Function|Care|Logistics|Weight|Availability|Edition|Framing|Materials?|Finish|Technique|Lead time|Fulfillment|Note)\b\s*:?|$)/i,
  );
  return m ? m[1].trim() : null;
}

/** "5-1/2" -> 5.5, "8 1/4" -> 8.25, "3/4" -> 0.75, "11.5" -> 11.5 */
function num(s: string): number {
  const t = s.trim();
  let m = t.match(/^(\d+(?:\.\d+)?)[\s-]+(\d+)\/(\d+)$/);
  if (m) return +m[1] + +m[2] / +m[3];
  m = t.match(/^(\d+)\/(\d+)$/);
  if (m) return +m[1] / +m[2];
  return parseFloat(t);
}

const N = String.raw`\d+(?:\.\d+)?(?:[\s-]+\d+\/\d+)?|\d+\/\d+`;
const SEP = String.raw`\s*(?:"|in\.?|”)?\s*(?:\([a-z]\))?\s*[a-z]{0,4}\s*[x×X*]\s*`;

function firstGroup(text: string): number[] | null {
  const re = new RegExp(`(${N})${SEP}(${N})(?:${SEP}(${N}))?`, 'i');
  const m = text.match(re);
  if (!m) return null;
  return [m[1], m[2], m[3]].filter(Boolean).map(num);
}

export function parseDims(dimsText: string | null | undefined, kind: Kind): ParsedDims {
  if (!dimsText) return { heightIn: null, widthIn: null, status: 'missing' };
  let t = dimsText.replace(/[“”″]/g, '"').replace(/×/g, 'x').replace(/\s+/g, ' ');

  // Framed size wins for wall art ("11 x 17 framed", "Framed: 16.5X12.5").
  if (kind === 'wall') {
    const after = t.match(new RegExp(`framed\\s*:?\\s*((?:${N})\\s*"?\\s*x\\s*(?:${N}))`, 'i'));
    const before = t.match(new RegExp(`((?:${N})\\s*"?\\s*x\\s*(?:${N}))\\s*"?\\s*\\(?framed`, 'i'));
    const pick = after?.[1] ?? before?.[1];
    if (pick) t = pick;
  }

  // Labeled height: 11" Ht, 11h, 12(h), 11.5"h, Height 9
  const hm =
    t.match(new RegExp(`(${N})\\s*"?\\s*\\(?\\s*(?:ht|h|height|high|tall)\\b`, 'i')) ??
    t.match(new RegExp(`(?:height|ht)\\s*:?\\s*(${N})`, 'i'));
  if (hm) {
    const wm =
      t.match(new RegExp(`(${N})\\s*"?\\s*(?:dia(?:meter)?)\\s*\\(?\\s*exterior`, 'i')) ??
      t.match(new RegExp(`(${N})\\s*"?\\s*\\(?\\s*(?:w|wide|width|dia|diameter)\\b`, 'i')) ??
      t.match(new RegExp(`(?:width|dia(?:meter)?)\\s*:?\\s*(${N})`, 'i'));
    const dm =
      t.match(new RegExp(`(${N})\\s*"?\\s*\\(?\\s*(?:d|deep|depth|l|long|length)\\b\\)?`, 'i')) ??
      t.match(new RegExp(`(?:depth|length)\\s*:?\\s*(${N})`, 'i'));
    return { heightIn: num(hm[1]), widthIn: wm ? num(wm[1]) : null, depthIn: dm ? num(dm[1]) : null, status: 'labeled' };
  }

  // Header that names the order: "10 x 4 x 6 in. (H x W x D)"
  const g = firstGroup(t);
  if (g && /\(\s*H\s*x\s*W/i.test(t)) return { heightIn: g[0], widthIn: g[1] ?? null, depthIn: g[2] ?? null, status: 'labeled' };

  // Unlabeled "A x B (x C)": most listings put height first. A guess to confirm.
  // The app matches these numbers to the cutout's shape, so their order matters less.
  if (g && g[0] > 0) return { heightIn: g[0], widthIn: g[1] ?? null, depthIn: g[2] ?? null, status: 'guess' };

  return { heightIn: null, widthIn: null, status: 'missing' };
}

const OBJECT_WORDS =
  /\b(vase|vases|bowl|planter|lamp|cups?|menorah|jars?|bottle|flask|moonflask|tea ?set|teaset|sake|pitcher|platter|sculpture|vessel|mugs?|egg\d*|pot|peapod|kiddush|mezze)\b/i;
const WALL_WORDS =
  /\b(print|painting|drawing|photograph|photography|photogravure|canvas|framed|ketubah|wall art|wall-hung|wall hanging|collage|etching|giclee|linocut|watercolou?r|acrylic|oil on|gouache|mixed media|archival|inkjet|mezuzah|relief|hangs?|hanging)\b/i;

/** Object (stands on a surface) or wall piece (hangs). A guess to confirm. */
export function guessKind(name: string, description: string): Kind {
  if (OBJECT_WORDS.test(name)) return 'object';
  if (WALL_WORDS.test(name)) return 'wall';
  if (WALL_WORDS.test(description)) return 'wall';
  return 'object';
}

export interface KindCall { kind: Kind; sure: boolean; why: string }

/**
 * Object or wall piece, and whether the call is clear enough to use without asking Kiramika.
 * Clear when the name says it ("Print", "Vase") and says nothing the other way, or when the
 * artist's other confirmed pieces (3 or more) are all one type and nothing in the listing says otherwise.
 * Anything mixed or unknown stays a guess for Kiramika to confirm.
 */
export function autoKind(name: string, description: string, artist?: { wall: number; object: number }): KindCall {
  const nObj = OBJECT_WORDS.test(name), nWall = WALL_WORDS.test(name);
  const dObj = OBJECT_WORDS.test(description), dWall = WALL_WORDS.test(description);
  const word = (re: RegExp, t: string) => (t.match(re)?.[0] ?? '').toLowerCase();
  if (nObj && !nWall) return { kind: 'object', sure: true, why: `name says "${word(OBJECT_WORDS, name)}"` };
  if (nWall && !nObj) return { kind: 'wall', sure: true, why: `name says "${word(WALL_WORDS, name)}"` };
  if (!nObj && !nWall && artist) {
    const total = artist.wall + artist.object;
    if (total >= 3 && artist.object === 0 && !dObj)
      return { kind: 'wall', sure: true, why: `all ${total} of this artist's other pieces hang on a wall` };
    if (total >= 3 && artist.wall === 0 && !dWall)
      return { kind: 'object', sure: true, why: `all ${total} of this artist's other pieces stand on a surface` };
  }
  return { kind: guessKind(name, description), sure: false, why: 'not clear from the listing' };
}

/** "Peach Ranunculus by Michael Golden" -> "Peach Ranunculus" */
export function cleanName(name: string, artist: string | null): string {
  const n = name.replace(/\s+/g, ' ').trim();
  if (artist) {
    const re = new RegExp(`\\s+by\\s+${artist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
    if (re.test(n)) return n.replace(re, '');
  }
  return n.replace(/\s+by\s+[^,]+$/i, '').trim() || n;
}

export function artistFrom(breadcrumbs: string[], name: string): string | null {
  const i = breadcrumbs.findIndex((b) => /filter by artist/i.test(b));
  if (i >= 0 && breadcrumbs[i + 1]) return breadcrumbs[i + 1];
  const m = name.match(/\bby\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

/** Short, readable description for the details panel: the story before the spec lines, cut at a sentence. */
export function excerpt(desc: string, max = 420): string {
  const specAt = desc.search(/\b(Dimensions?|Materials?|Function|Care|Logistics|Weight|Availability|Edition|Framing|Lead time|Fulfillment)\b\s*(\([^)]*\))?\s*:/i);
  let s = (specAt > 40 ? desc.slice(0, specAt) : desc).trim();
  if (s.length <= max) return s;
  s = s.slice(0, max);
  const end = Math.max(s.lastIndexOf('. '), s.lastIndexOf('! '), s.lastIndexOf('? '));
  return end > max * 0.5 ? s.slice(0, end + 1) : s.replace(/\s+\S*$/, '') + '…';
}
