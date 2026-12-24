// Tight slab stills (Trevor, Dec 8 2026: "the slab is way too small on the product card"). The PC worker's stills are
// square 1080 px transparent PNGs with the slab floating in the middle (the same framing as the turntable video, so
// the video's poster lines up). Product cards, Card Details and the reveal print want the slab itself, so this crops
// a still to the slab's own outline (its alpha bounding box) plus a small margin. JPEG or opaque stills come back
// unchanged. Results are kept in memory per render version; the CDN caches the URL for a year on top of that.
import { PNG } from "pngjs";

const PAD = 0.03; // margin around the slab, as a share of the slab's height
const ALPHA_MIN = 24; // ignore faint glow/shadow pixels when finding the outline
const cache = new Map<string, Uint8Array>();
const CACHE_MAX = 200;

const isPng = (b: Uint8Array) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** Crop a transparent PNG to its visible content. Returns the input when it isn't a PNG, has no alpha, or fails. */
export function trimStill(data: Uint8Array): Uint8Array {
  if (!isPng(data)) return data;
  try {
    const png = PNG.sync.read(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    const { width: w, height: h, data: px } = png;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (px[row + x * 4 + 3] >= ALPHA_MIN) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return data; // fully transparent
    const pad = Math.round((y1 - y0 + 1) * PAD);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    if (cw >= w && ch >= h) return data; // nothing to crop (opaque or edge to edge)
    const out = new PNG({ width: cw, height: ch });
    PNG.bitblt(png, out, x0, y0, cw, ch, 0, 0);
    return new Uint8Array(PNG.sync.write(out));
  } catch {
    return data;
  }
}

/** trimStill with a small in-memory cache, keyed by the caller (render id + version + file). */
export function trimStillCached(key: string, data: Uint8Array): Uint8Array {
  const hit = cache.get(key);
  if (hit) return hit;
  const out = trimStill(data);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return out;
}

// WebP stills (Trevor, Dec 14 2026: "everything is loading much slower ... the slabs are definitely part of the issue"):
// the tight transparent PNGs average ~530 KB each, so a pool with 70+ slabs downloaded ~35 MB of pictures. The same
// cropped still re-encoded as lossy WebP with alpha is ~50-130 KB at the same size. Encoded once per render version and
// kept in memory; the URL is immutable, so browsers and the CDN cache it for a year. PNG stays served for old links.
const webpCache = new Map<string, Uint8Array>();
const WEBP_CACHE_MAX = 400; // a slab can have a full and a small still in here
const webpWork = new Map<string, Promise<Uint8Array | null>>();
type SharpImage = { resize(o: { width: number; withoutEnlargement: boolean }): SharpImage; webp(o: Record<string, unknown>): { toBuffer(): Promise<Buffer> } };
type SharpFn = ((input: Buffer) => SharpImage) & { cache?(o: boolean): void; concurrency?(n: number): void };
let sharpMod: Promise<SharpFn | null> | null = null;
const loadSharp = () => (sharpMod ??= import("sharp").then((m) => {
  const s = ((m as { default?: unknown }).default ?? m) as unknown as SharpFn;
  try { s.cache?.(false); s.concurrency?.(1); } catch {}
  return s;
}).catch(() => null));

/** The still as WebP (alpha kept), shrunk to `width` when given, or null when it can't be encoded (caller serves the PNG instead). */
export async function webpStillCached(key: string, data: Uint8Array, width?: number): Promise<Uint8Array | null> {
  const hit = webpCache.get(key);
  if (hit) return hit;
  let job = webpWork.get(key);
  if (!job) {
    job = (async () => {
      const sharp = await loadSharp();
      if (!sharp) return null;
      try {
        const still = sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
        const buf = await (width ? still.resize({ width, withoutEnlargement: true }) : still)
          .webp({ quality: width ? 80 : 82, alphaQuality: 90, effort: 4 }).toBuffer();
        const out = new Uint8Array(buf);
        if (webpCache.size >= WEBP_CACHE_MAX) webpCache.delete(webpCache.keys().next().value as string);
        webpCache.set(key, out);
        return out;
      } catch {
        return null;
      } finally {
        webpWork.delete(key);
      }
    })();
    webpWork.set(key, job);
  }
  return job;
}
