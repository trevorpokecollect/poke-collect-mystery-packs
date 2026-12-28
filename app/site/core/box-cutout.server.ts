// Booster box pictures (Trevor, Dec 15 2026 Box Hunt: "make sure that they are cropped well and work with the openings").
// TCGplayer's booster box shots are the box (often with display art rising above it) on a white square. On Cardbit's dark
// pages, the opening and the 3D Mystery Box that white square showed as a white card. This cuts the box out: the white
// that touches the picture's edge is made clear (flood fill, so white artwork inside the box is never touched), the soft
// light fringe next to it fades out, and the picture is trimmed to the box with a small margin. Served as WebP with alpha
// from /api/card-image?u=…&cut=box and kept in memory.

const WHITE = 232; // min(r,g,b) at or above this, with little color, is background
const FRINGE = 196; // light neutral pixels next to the background fade out between FRINGE and WHITE
const PAD = 0.02;
const CACHE_MAX = 60;
const cache = new Map<string, Uint8Array>();
const work = new Map<string, Promise<Uint8Array | null>>();

type Img = { data: Uint8Array; width: number; height: number };

/** Clear the edge-connected white of an RGBA picture in place; returns the box's bounding box (or null if nothing left). */
export function keyEdgeWhite(img: Img) {
  const { data: p, width: w, height: h } = img;
  const n = w * h;
  const bg = new Uint8Array(n);
  const neutral = (i: number) => {
    const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
    return Math.max(r, g, b) - Math.min(r, g, b) < 24;
  };
  const white = (i: number) => Math.min(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]) >= WHITE && neutral(i);
  const st: number[] = [];
  for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
  while (st.length) {
    const i = st.pop()!;
    if (bg[i] || !white(i)) continue;
    bg[i] = 1;
    const x = i % w;
    if (x > 0) st.push(i - 1);
    if (x < w - 1) st.push(i + 1);
    if (i >= w) st.push(i - w);
    if (i < n - w) st.push(i + w);
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < n; i++) {
    if (bg[i]) { p[i * 4 + 3] = 0; continue; }
    const x = i % w, y = (i / w) | 0;
    // fringe: a light neutral pixel touching the background fades by how light it is
    const nearBg = (x > 0 && bg[i - 1]) || (x < w - 1 && bg[i + 1]) || (y > 0 && bg[i - w]) || (y < h - 1 && bg[i + w]);
    if (nearBg && neutral(i)) {
      const m = Math.min(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]);
      if (m > FRINGE) p[i * 4 + 3] = Math.round(255 * Math.min(1, (WHITE - m) / (WHITE - FRINGE)));
    }
    if (p[i * 4 + 3] < 24) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const pad = Math.round((y1 - y0 + 1) * PAD);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  return { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

type Sharp = (input: Buffer, o?: Record<string, unknown>) => {
  ensureAlpha(): ReturnType<Sharp>;
  raw(): ReturnType<Sharp>;
  extract(r: { left: number; top: number; width: number; height: number }): ReturnType<Sharp>;
  webp(o: Record<string, unknown>): ReturnType<Sharp>;
  toBuffer(o?: { resolveWithObject: true }): Promise<Buffer & { data?: Buffer; info?: { width: number; height: number; channels: number } }>;
};
let sharpMod: Promise<Sharp | null> | null = null;
const loadSharp = () => (sharpMod ??= import("sharp").then((m) => ((m as { default?: unknown }).default ?? m) as unknown as Sharp).catch(() => null));

async function cut(data: ArrayBuffer): Promise<Uint8Array | null> {
  const sharp = await loadSharp();
  if (!sharp) return null;
  const res = (await sharp(Buffer.from(data)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })) as unknown as { data: Buffer; info: { width: number; height: number; channels: number } };
  if (res.info.channels !== 4) return null;
  const px = new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
  const box = keyEdgeWhite({ data: px, width: res.info.width, height: res.info.height });
  if (!box) return null;
  const out = await sharp(Buffer.from(px.buffer, px.byteOffset, px.byteLength), { raw: { width: res.info.width, height: res.info.height, channels: 4 } })
    .extract(box).webp({ quality: 86, alphaQuality: 90, effort: 4 }).toBuffer();
  return new Uint8Array(out);
}

/** The box cut out of its white background, as WebP; null when it can't be done (caller serves the original). */
export function boxCutoutCached(key: string, data: ArrayBuffer): Promise<Uint8Array | null> {
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  let job = work.get(key);
  if (!job) {
    job = cut(data).then((out) => {
      if (out) {
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
        cache.set(key, out);
      }
      return out;
    }).catch(() => null).finally(() => work.delete(key));
    work.set(key, job);
  }
  return job;
}

const TCG = /^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//;
/** A booster box's TCGplayer picture, served cut out (other pictures unchanged). */
export const isBoosterBox = (kind: string | null | undefined, sealedType: string | null | undefined, name?: string | null) =>
  kind === "sealed" && /booster[\s_-]*box/i.test(`${sealedType ?? ""} ${name ?? ""}`);
/** Any whole sealed box a Box Hunt can hide: booster boxes, Elite Trainer Boxes and Ultra-Premium Collections (Trevor, Dec 28
 *  2026: a Prismatic Evolutions Pokemon Center ETB and the two 30th UPCs join the hunt). */
export const isWholeBox = (kind: string | null | undefined, sealedType: string | null | undefined, name?: string | null) =>
  isBoosterBox(kind, sealedType, name) || (kind === "sealed" && /elite trainer box|ultra[\s-]*premium/i.test(`${sealedType ?? ""} ${name ?? ""}`));

/** Boxes with white artwork that runs to the edge of TCGplayer's white square: the automatic cut eats it, so these have a
 *  picture cut out by hand in public/site/img/sealed, by TCGplayer product id. */
export const HAND_CUT = new Set(["593324", "704190", "704191"]);
const cutUrl = (image: string) =>
  // v=2 on the hand-cut ones: browsers and the CDN may hold the automatic cut for a week under the old address.
  `/api/card-image?cut=box${HAND_CUT.has(tcgProductId(image) ?? "") ? "&v=2" : ""}&u=` + encodeURIComponent(image.replace(/\/fit-in\/\d+x\d+\//, "/fit-in/1000x1000/"));

export const boxPicture = (image: string | null, kind: string | null | undefined, sealedType: string | null | undefined, name?: string | null) =>
  image && isWholeBox(kind, sealedType, name) && TCG.test(image) ? cutUrl(image) : image;

/** Pack Chase bar (Dec 18 2026): a sealed booster PACK shown on the dark event bar, cut out of its white square the same
 *  way (the cut works on any TCGplayer product shot; other pictures unchanged). */
export const sealedCutPicture = (image: string | null, kind: string | null | undefined) =>
  image && kind === "sealed" && TCG.test(image) ? cutUrl(image) : image;

/** A copy's picture for a list (profile Best Pulls, Vault): a sealed product's own photo first, and a booster box cut out
 *  of its white square (Trevor, Dec 16 2026: "make sure booster boxes show up cropped everywhere on the site"). */
export const copyPicture = (c: { image?: string | null; photos?: unknown; kind?: string | null; sealedType?: string | null; name?: string | null }) =>
  boxPicture((c.kind === "sealed" && Array.isArray(c.photos) && typeof c.photos[0] === "string" ? (c.photos[0] as string) : null) ?? c.image ?? null, c.kind, c.sealedType, c.name);

/** What a TCGplayer product is on Cardbit, from the copies listed: "sealed", "card" (raw card or slab) or null (never listed). */
export type ProductKind = "sealed" | "card" | null;
type KindDb = { siteCopy: { findFirst(a: { where: Record<string, unknown>; select: { kind: true } }): Promise<{ kind: string } | null> } };
const KIND_TTL = 10 * 60 * 1000;
const kinds = new Map<string, { kind: ProductKind; at: number }>();
export const tcgProductId = (url: string) => (/\/(\d{1,10})(?:_in_\d+x\d+)?\.jpg$/.exec(url) ?? [])[1] ?? null;
export async function productKind(db: KindDb, id: string, now = Date.now()): Promise<ProductKind> {
  const hit = kinds.get(id);
  if (hit && now - hit.at < KIND_TTL) return hit.kind;
  const same = { OR: [{ tcgplayerId: Number(id) }, { image: { endsWith: `/${id}.jpg` } }, { image: { contains: `/${id}_in_` } }] };
  const select = { kind: true } as const;
  const kind: ProductKind = Number(id) > 2147483647 ? null
    : (await db.siteCopy.findFirst({ where: { kind: "sealed", ...same }, select })) ? "sealed"
    : (await db.siteCopy.findFirst({ where: same, select })) ? "card" : null;
  if (kinds.size >= 2000) kinds.delete(kinds.keys().next().value as string);
  kinds.set(id, { kind, at: now });
  return kind;
}
/** Whether to cut this product's white away. A mostly white card (Reshiram ex 173/086, Dec 22 2026) looks like a box on
 *  white, and the cut ate its artwork, so a listed card is never cut. `auto` = the browser only guessed from the pixels
 *  that it's a box (cardbit-site-sealed.js), so the product must also be listed as sealed. */
export const mayCut = (kind: ProductKind, auto: boolean) => kind === "sealed" || (kind === null && !auto);
