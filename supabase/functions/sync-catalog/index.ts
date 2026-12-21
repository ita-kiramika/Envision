// Keeps the planner's catalog equal to what's for sale on the store.
//
// Runs hourly (pg_cron) and on demand. Four jobs:
//   1. catalog: read every product from the store (Wix today), update name/artist/price/link/photo,
//      availability and whether more than one is available (for "Add another" in the planner),
//      read sizes from the description. Pieces that sold out, were hidden or were deleted are
//      marked unavailable, never deleted. Sizes and types Kiramika has confirmed are never
//      overwritten. A type that's clear from the listing (the name says "Print" or "Vase", or every
//      other piece by the artist is one type) is set on its own (kind_status "auto",
//      with the reason in kind_note); the rest wait in admin for Kiramika.
//   2. cutouts: make the transparent image each piece needs to be placed in a photo.
//      Wall pieces use the store photo as is; objects go through the photo tool's
//      background removal (AI_URL) when it is configured.
//   3. aspects: record each cutout's width / height so the planner can size pieces without
//      downloading every image first.
//   4. thumbs: a small copy of each cutout (240 px) for the list of pieces, so the planner
//      doesn't download every full-size cutout just to show the list. Remade when the cutout changes.
//
// Store adapter: fetchStoreProducts() is the only Wix-specific part. Swap it when the store moves.
// Auth: header x-sync-secret must match private.app_settings('sync_secret').
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { artistFrom, autoKind, cleanName, extractDimsText, orientToPhoto, parseDims, excerpt } from "./parse.ts";
import { imageSize } from "./imagesize.ts";

interface StoreProduct {
  sourceId: string;
  slug: string;
  name: string;
  artist: string | null;
  price: string | null;
  url: string;
  imageUrl: string | null;
  gallery: string[];
  available: boolean;
  /** Shop categories under All Products (Ceramics, Made to Order, NYC Pickup...). Null when they can't be read. */
  categories: string[] | null;
  priceNum: number | null;
  listedAt: string | null;
  description: string;
}

const APP_URL = Deno.env.get("APP_URL") ?? "https://envision.kiramika.com/";
const WIX_SITE_ID = Deno.env.get("WIX_SITE_ID") ?? "c7b6fbff-5919-4f18-8196-e626ab9010df";

async function fetchStoreProducts(): Promise<StoreProduct[]> {
  const key = Deno.env.get("WIX_API_KEY");
  if (!key) throw new Error("WIX_API_KEY is not set");
  const out: StoreProduct[] = [];
  const cats = await fetchShopCategories(key);
  let cursor: string | undefined;
  for (let page = 0; page < 30; page++) {
    const body = {
      fields: ["URL", "CURRENCY", "PLAIN_DESCRIPTION", "BREADCRUMBS_INFO", "MEDIA_ITEMS_INFO", "ALL_CATEGORIES_INFO"],
      query: cursor ? { cursorPaging: { limit: 100, cursor } } : { cursorPaging: { limit: 100 } },
    };
    const r = await fetch("https://www.wixapis.com/stores/v3/products/query", {
      method: "POST",
      headers: { Authorization: key, "wix-site-id": WIX_SITE_ID, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`Wix ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const data = await r.json();
    for (const p of data.products ?? []) {
      const crumbs = (p.breadcrumbsInfo?.breadcrumbs ?? []).map((b: { categoryName: string }) => b.categoryName);
      const url: string = p.url?.url ?? "";
      out.push({
        sourceId: p.id,
        slug: url.split("/").pop() || p.slug || p.id,
        name: p.name,
        artist: artistFrom(crumbs, p.name),
        price: p.actualPriceRange?.minValue?.formattedAmount ?? null,
        url,
        imageUrl: p.media?.main?.image?.url ?? null,
        gallery: (p.media?.itemsInfo?.items ?? [])
          .map((m: { image?: { url?: string } }) => m.image?.url)
          .filter((u: string | undefined): u is string => !!u),
        available: p.visible === true && p.inventory?.availabilityStatus !== "OUT_OF_STOCK",
        categories: cats
          ? [...new Set((p.allCategoriesInfo?.categories ?? []).map((c: { id: string }) => cats.get(c.id)).filter((n: string | undefined): n is string => !!n))]
          : null,
        priceNum: Number.isFinite(Number(p.actualPriceRange?.minValue?.amount)) && p.actualPriceRange?.minValue?.amount != null ? Number(p.actualPriceRange.minValue.amount) : null,
        listedAt: p.createdDate ?? null,
        description: (p.plainDescription ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(),
      });
    }
    cursor = data.pagingMetadata?.cursors?.next;
    if (!data.pagingMetadata?.hasNext || !cursor) break;
  }
  return out;
}

/**
 * The shop's filter categories: the ones directly under All Products (Ceramics, Wall Art, Made to Order,
 * NYC Pickup...), by id. "Filter by Artist" is left out, since the artist is already known. Null when
 * Wix can't be read, so the last known categories stay.
 */
async function fetchShopCategories(key: string): Promise<Map<string, string> | null> {
  try {
    const r = await fetch("https://www.wixapis.com/categories/v1/categories/query", {
      method: "POST",
      headers: { Authorization: key, "wix-site-id": WIX_SITE_ID, "Content-Type": "application/json" },
      body: JSON.stringify({ query: { cursorPaging: { limit: 100 } }, treeReference: { appNamespace: "@wix/stores" } }),
    });
    if (!r.ok) return null;
    const all = ((await r.json()).categories ?? []) as { id: string; name: string; visible?: boolean; slug?: string; parentCategory?: { id?: string } }[];
    const root = all.find((c) => c.slug === "all-products")?.id;
    if (!root) return null;
    const out = new Map<string, string>();
    // The shop's filters are the children of All Products, plus Prints, which sits at the top of the store menu.
    for (const c of all) {
      if (c.visible === false || c.slug === "filter-by-artist") continue;
      if (c.parentCategory?.id === root || c.slug === "prints") out.set(c.id, c.name.trim());
    }
    return out;
  } catch (_e) {
    return null;
  }
}

/**
 * Which pieces have more than one available (prints, editions, made to order): any variant with
 * more than 1 in stock, or one that doesn't track stock. Variants that are only a delivery choice
 * (pickup or shipping) share the same piece, so they are not added up. Null when Wix can't be read,
 * so the last known answer stays.
 */
async function fetchMultiples(): Promise<Map<string, boolean> | null> {
  try {
    const key = Deno.env.get("WIX_API_KEY")!;
    const out = new Map<string, boolean>();
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const r = await fetch("https://www.wixapis.com/stores/v3/inventory-items/query", {
        method: "POST",
        headers: { Authorization: key, "wix-site-id": WIX_SITE_ID, "Content-Type": "application/json" },
        body: JSON.stringify({ query: { cursorPaging: cursor ? { limit: 1000, cursor } : { limit: 1000 } } }),
      });
      if (!r.ok) return null;
      const data = await r.json();
      for (const it of data.inventoryItems ?? []) {
        const many = !it.trackQuantity || (it.quantity ?? 0) > 1;
        out.set(it.productId, (out.get(it.productId) ?? false) || many);
      }
      cursor = data.pagingMetadata?.cursors?.next;
      if (!cursor) break;
    }
    return out;
  } catch (_e) {
    return null;
  }
}

type Row = Record<string, unknown>;

async function syncCatalog(db: SupabaseClient) {
  const store = await fetchStoreProducts();
  const multiples = await fetchMultiples();
  const { data: existing, error } = await db.from("products").select("*").eq("source", "wix");
  if (error) throw error;
  const bySource = new Map((existing ?? []).map((r: Row) => [r.source_id as string, r]));
  const now = new Date().toISOString();
  // What each artist's confirmed pieces are, to settle listings that don't say.
  const byArtist = new Map<string, { wall: number; object: number }>();
  for (const r of existing ?? []) {
    if (r.kind_status !== "confirmed" || !r.artist) continue;
    const a = byArtist.get(r.artist as string) ?? { wall: 0, object: 0 };
    a[r.kind === "wall" ? "wall" : "object"]++;
    byArtist.set(r.artist as string, a);
  }

  const rows = store.map((p, i) => {
    const old = bySource.get(p.sourceId) as Row | undefined;
    const confirmed = old?.kind_status === "confirmed";
    const call = autoKind(p.name, p.description, p.artist ? byArtist.get(p.artist) : undefined);
    const kind = confirmed ? (old!.kind as "object" | "wall") : call.kind;
    const kindStatus = confirmed ? "confirmed" : call.sure ? "auto" : "guess";
    const dimsText = extractDimsText(p.description);
    // Unlabeled "A x B" sizes follow the shape of the piece's cutout.
    const photoAspect = old ? Number(old.cutout_aspect) || null : null;
    const dims = orientToPhoto(parseDims(dimsText, kind), kind, photoAspect);
    const keepDims = old?.dims_status === "confirmed";
    // A photo Kiramika chose for the cutout stays chosen while it's still on the listing.
    const keepChoice = !!old?.cutout_photo && p.gallery.includes(old.cutout_photo as string);
    const source = keepChoice ? (old!.cutout_photo as string) : p.imageUrl;
    // A new photo, or a type the sync changed on its own, needs a new cutout (never over one Kiramika uploaded).
    const kindChanged = !!old && !confirmed && old.kind !== kind;
    const photoChanged = old && !["manual", "pending"].includes(old.cutout_status as string) && (old.cutout_image_source !== source || kindChanged);
    return {
      id: (old?.id as string) ?? p.slug,
      source: "wix",
      source_id: p.sourceId,
      name: cleanName(p.name, p.artist),
      artist: p.artist ?? "",
      price: p.price,
      price_num: p.priceNum,
      listed_at: p.listedAt,
      categories: p.categories ?? ((old?.categories as string[] | null) ?? null),
      product_url: p.url,
      image_url: p.imageUrl,
      gallery: p.gallery,
      cutout_photo: keepChoice ? old!.cutout_photo : null,
      cutout_boxes: keepChoice ? old!.cutout_boxes : null,
      available: p.available,
      multiple: multiples ? (multiples.get(p.sourceId) ?? false) : ((old?.multiple as boolean | null) ?? null),
      active: (old?.active as boolean) ?? true,
      kind,
      kind_status: kindStatus,
      kind_note: confirmed ? (old!.kind_note ?? null) : call.why,
      kind_auto_at: kindStatus === "auto" ? ((old?.kind_status === "auto" && old.kind_auto_at) || now) : null,
      dims_text: dimsText,
      description: excerpt(p.description) || null,
      height_in: keepDims ? old!.height_in : dims.heightIn,
      width_in: keepDims ? old!.width_in : dims.widthIn,
      depth_in: keepDims ? old!.depth_in : (dims.depthIn ?? (old?.depth_in as number | null) ?? null),
      dims_status: keepDims ? "confirmed" : dims.status,
      cutout_url: photoChanged ? null : (old?.cutout_url ?? null),
      cutout_aspect: photoChanged ? null : (old?.cutout_aspect ?? null),
      cutout_status: photoChanged || !old ? "pending" : old.cutout_status,
      cutout_image_source: photoChanged || !old ? null : old.cutout_image_source,
      sort: i,
      synced_at: now,
    };
  });

  for (let i = 0; i < rows.length; i += 200) {
    const { error: e } = await db.from("products").upsert(rows.slice(i, i + 200), { onConflict: "id" });
    if (e) throw e;
  }
  const live = new Set(store.map((p) => p.sourceId));
  const gone = (existing ?? []).filter((r: Row) => !live.has(r.source_id as string) && r.available).map((r: Row) => r.id);
  if (gone.length) await db.from("products").update({ available: false, synced_at: now }).in("id", gone);
  return { storeProducts: store.length, forSale: store.filter((p) => p.available).length, markedUnavailable: gone.length, stockRead: multiples != null, categoriesRead: store.some((p) => p.categories != null) };
}

/** Storage keys must be plain ASCII: "formation-n-9-בּית" -> "formation-n-9-k3x9a". */
function storageKey(id: string): string {
  const base = id.normalize("NFKD").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 80);
  if (base === id) return id;
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return `${base || "piece"}-${h.toString(36)}`;
}

/** A set (cups, a pair, "Vases") keeps every part of the photo; a single piece keeps only the main object. */
export function isSet(name: string | null | undefined): boolean {
  const n = (name ?? "").toLowerCase();
  return /\b(set|pair|trio|duo|collection)\b|\(\s*\d+\s*\)|\b\d+\s*(pc|pcs|piece|pieces)\b/.test(n) ||
    /\b(vases|cups|mugs|bowls|plates|jars|tumblers|candlesticks|candleholders|bottles|planters|dishes|coasters|egg cups)\b/.test(n);
}

/** A print, painting or photograph is a flat rectangle: the photo tool never cuts a shape out of it. */
export function isFlat(name: string | null | undefined): boolean {
  return /\b(print|prints|painting|photograph|photogravure|canvas|giclee|linocut|etching|lithograph|serigraph|screenprint|watercolou?r|drawing|poster)\b/i.test(name ?? "");
}

async function makeCutouts(db: SupabaseClient, limit: number, onlyId?: string) {
  const aiUrl = Deno.env.get("AI_URL")?.replace(/\/$/, "");
  let q = db.from("products").select("id,name,kind,image_url,height_in,width_in,cutout_photo,cutout_boxes,cutout_url")
    .in("cutout_status", ["pending"]).not("image_url", "is", null);
  if (onlyId) q = q.eq("id", onlyId); // asked for from admin
  // Otherwise only pieces whose type is settled (confirmed, or clear from the listing): a wrong guess makes a wrong cutout.
  else q = q.eq("available", true).eq("active", true).in("kind_status", ["confirmed", "auto"]);
  if (!aiUrl) q = q.eq("kind", "wall"); // without the photo tool, wall art uses the store photo as is
  const { data: todo } = await q.order("sort").limit(limit);
  let made = 0, skipped = 0, failed = 0;
  for (const p of todo ?? []) {
    const photo = (p.cutout_photo as string | null) ?? p.image_url;
    const boxes = Array.isArray(p.cutout_boxes) && p.cutout_boxes.length ? p.cutout_boxes : null;
    try {
      let bytes: Uint8Array, type: string, ext: string;
      if (aiUrl) {
        // Wall art: the photo tool finds the piece (often shown hanging in a room) and straightens it.
        // Tabletop pieces: background removal.
        const aspect = p.kind === "wall" && p.height_in && p.width_in ? Number(p.width_in) / Number(p.height_in) : null;
        const ask = () => fetch(`${aiUrl}/api/cutout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // boxes: Kiramika marked the piece in the photo, so only what's inside is cut out.
          // set: a single piece keeps only the main object, so props beside it drop out.
          // strong: asked for again from admin, so use the full model (slower, cleaner edges).
          body: JSON.stringify({ image_url: `${photo}/v1/fit/w_1800,h_1800,q_95/file.png`, kind: p.kind, aspect, boxes, set: isSet(p.name as string), flat: p.kind === "wall" && isFlat(p.name as string), strong: !!onlyId }),
        });
        // The photo tool is small: when it's busy or restarting, wait and ask once more.
        let r = await ask().catch(() => null);
        if (!r || r.status === 429 || r.status >= 500) {
          await new Promise((ok) => setTimeout(ok, 20000));
          r = await ask();
        }
        if (!r.ok) throw new Error(`cutout ${r.status}`);
        bytes = new Uint8Array(await r.arrayBuffer()); type = "image/webp"; ext = "webp";
      } else {
        // WEBP keeps transparency. (JPEG turned see-through backgrounds black.)
        const r = await fetch(`${photo}/v1/fit/w_1600,h_1600,q_90/file.webp`);
        if (!r.ok) throw new Error(`image ${r.status}`);
        bytes = new Uint8Array(await r.arrayBuffer()); type = "image/webp"; ext = "webp";
      }
      // A new file name each time, so the cutout before it stays and admin can go back to it.
      const path = `${storageKey(p.id)}-${Date.now().toString(36)}.${ext}`;
      const up = await db.storage.from("product-cutouts").upload(path, bytes, { contentType: type, upsert: true });
      if (up.error) throw up.error;
      const url = db.storage.from("product-cutouts").getPublicUrl(path).data.publicUrl;
      const size = imageSize(bytes);
      await db.from("products").update({
        cutout_prev_url: p.cutout_url ?? null,
        cutout_url: url, cutout_status: "ready", cutout_image_source: photo,
        cutout_aspect: size ? size.w / size.h : null,
      }).eq("id", p.id);
      made++;
    } catch (_e) {
      await db.from("products").update({ cutout_status: "failed" }).eq("id", p.id);
      failed++;
    }
  }
  const { count: waiting } = aiUrl ? { count: 0 } : await db.from("products").select("id", { count: "exact", head: true })
    .eq("available", true).eq("active", true).eq("cutout_status", "pending").eq("kind", "object").in("kind_status", ["confirmed", "auto"]);
  return { cutoutsMade: made, cutoutsFailed: failed, objectsWaitingForPhotoTool: (waiting ?? 0) + skipped };
}

/** Records each cutout's shape (width / height) so the planner can size pieces before their images load. */
async function fillAspects(db: SupabaseClient, limit: number) {
  const { data: todo } = await db.from("products").select("id,cutout_url")
    .not("cutout_url", "is", null).is("cutout_aspect", null).limit(limit);
  let filled = 0, unreadable = 0;
  for (const p of todo ?? []) {
    try {
      const r = await fetch(p.cutout_url as string);
      if (!r.ok) throw new Error(`image ${r.status}`);
      const size = imageSize(new Uint8Array(await r.arrayBuffer()));
      if (!size || !size.w || !size.h) throw new Error("unknown format");
      await db.from("products").update({ cutout_aspect: size.w / size.h }).eq("id", p.id);
      filled++;
    } catch (_e) {
      unreadable++;
    }
  }
  return { aspectsFilled: filled, aspectsUnreadable: unreadable };
}

/** Small copies of the cutouts for the list of pieces. thumb_src remembers which cutout each was made from. */
async function makeThumbs(db: SupabaseClient, limit: number) {
  const { data: rows } = await db.from("products").select("id,cutout_url,thumb_src").not("cutout_url", "is", null);
  const todo = (rows ?? []).filter((r) => r.thumb_src !== r.cutout_url).slice(0, limit);
  if (!todo.length) return { thumbsMade: 0, thumbsLeft: 0 };
  // Loaded here, so a problem with the image libraries can't stop the catalog sync.
  // ImageScript resizes; jSquash's WEBP codec reads the cutouts and writes the small copies.
  const { Image } = await import("https://deno.land/x/imagescript@1.3.0/mod.ts");
  const webp = await import("https://cdn.jsdelivr.net/npm/@jsquash/webp@1.5.0/decode.js");
  const { default: encoder } = await import("https://cdn.jsdelivr.net/npm/@jsquash/webp@1.5.0/codec/enc/webp_enc.js");
  const { defaultOptions } = await import("https://cdn.jsdelivr.net/npm/@jsquash/webp@1.5.0/meta.js");
  const g = globalThis as unknown as { ImageData?: unknown };
  g.ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
  const wasmAt = async (path: string) =>
    WebAssembly.compile(await (await fetch(`https://cdn.jsdelivr.net/npm/@jsquash/webp@1.5.0/${path}`)).arrayBuffer());
  await webp.init(await wasmAt("codec/dec/webp_dec.wasm"));
  const encWasm = await wasmAt("codec/enc/webp_enc.wasm");
  // deno-lint-ignore no-explicit-any
  const enc: any = await encoder({
    noInitialRun: true,
    instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => {
      const inst = new WebAssembly.Instance(encWasm, imports);
      done(inst);
      return inst.exports;
    },
  });
  const decode = async (bytes: Uint8Array) => {
    if (bytes[8] === 0x57 && bytes[9] === 0x45) { // "WEBP"
      const d = await webp.default(bytes.buffer as ArrayBuffer) as { data: Uint8ClampedArray; width: number; height: number };
      const img = new Image(d.width, d.height);
      img.bitmap.set(d.data);
      return img;
    }
    return await Image.decode(bytes);
  };
  let made = 0, failed = 0;
  const errors: string[] = [];
  for (const p of todo) {
    try {
      // A few early cutouts live in the app itself ("products/x.webp"), not in storage.
      const r = await fetch(new URL(p.cutout_url as string, APP_URL));
      if (!r.ok) throw new Error(`image ${r.status}`);
      const img = await decode(new Uint8Array(await r.arrayBuffer()));
      const max = 240;
      if (img.width > max || img.height > max) {
        if (img.width >= img.height) img.resize(max, Image.RESIZE_AUTO);
        else img.resize(Image.RESIZE_AUTO, max);
      }
      let bytes: Uint8Array, type = "image/webp", ext = "webp";
      try {
        const out = enc.encode(new Uint8ClampedArray(img.bitmap.buffer, img.bitmap.byteOffset, img.bitmap.length), img.width, img.height, { ...defaultOptions, quality: 80 });
        if (!out?.length) throw new Error("webp");
        bytes = new Uint8Array(out);
      } catch (_e) {
        bytes = await img.encode(3); type = "image/png"; ext = "png";
      }
      const path = `thumbs/${storageKey(p.id)}.${ext}`;
      const up = await db.storage.from("product-cutouts").upload(path, bytes, { contentType: type, upsert: true });
      if (up.error) throw up.error;
      const url = db.storage.from("product-cutouts").getPublicUrl(path).data.publicUrl + `?v=${Date.now()}`;
      await db.from("products").update({ thumb_url: url, thumb_src: p.cutout_url }).eq("id", p.id);
      made++;
    } catch (e) {
      failed++;
      if (errors.length < 3) errors.push(String(e).slice(0, 160));
    }
  }
  const left = (rows ?? []).filter((r) => r.thumb_src !== r.cutout_url).length - made;
  return { thumbsMade: made, thumbsFailed: failed, thumbsLeft: left, ...(errors.length ? { thumbErrors: errors } : {}) };
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ok } = await db.rpc("check_sync_secret", { s: req.headers.get("x-sync-secret") ?? "" });
  if (ok !== true) return new Response("unauthorized", { status: 401 });

  const job = new URL(req.url).searchParams.get("job") ?? "all";
  let onlyId: string | undefined;
  try {
    const b = await req.json();
    if (typeof b?.id === "string" && b.id) onlyId = b.id;
  } catch (_e) { /* no body */ }
  const limit = Math.min(60, Number(new URL(req.url).searchParams.get("limit") ?? 25));
  const result: Record<string, unknown> = {};
  try {
    if (job === "all" || job === "catalog") Object.assign(result, await syncCatalog(db));
    if (job === "all" || job === "cutouts") Object.assign(result, await makeCutouts(db, limit, onlyId));
    if (job === "all" || job === "aspects") Object.assign(result, await fillAspects(db, job === "aspects" ? 200 : 40));
    if (job === "all" || job === "thumbs") Object.assign(result, await makeThumbs(db, job === "thumbs" ? limit : 4));
    return Response.json({ ok: true, ...result });
  } catch (e) {
    return Response.json({ ok: false, error: String(e), ...result }, { status: 500 });
  }
});
