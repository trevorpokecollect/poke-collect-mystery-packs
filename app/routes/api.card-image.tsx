// GET /api/card-image?u=<TCGplayer product image URL>: the same picture, served from cardbit.com.
// Why (Nov 26 2026, Trevor): sideways scans (LEGEND halves, BREAK cards) are turned upright in the browser by
// redrawing them on a canvas (public/site/js/cardbit-site-upright.js). TCGplayer's image CDN sends no CORS
// header, so the canvas can't be exported and the card fell back to a CSS turn that left it small inside a
// landscape frame. Same-origin copies make the canvas path work. Only TCGplayer product image URLs and Card Broker Unlimited copies are accepted.
import type { LoaderFunctionArgs } from "react-router";
import { siteOn } from "../site/store/http.server";
import db from "../db.server";
import { HAND_CUT, boxCutoutCached, mayCut, productKind, tcgProductId } from "../site/core/box-cutout.server";

const ALLOWED: Array<[string, RegExp]> = [
  ["product-images.tcgplayer.com", /^\/fit-in\/\d{2,4}x\d{2,4}\/\d{1,10}\.jpg$/],
  ["tcgplayer-cdn.tcgplayer.com", /^\/product\/\d{1,10}_in_\d{2,4}x\d{2,4}\.jpg$/],
  // Card Broker's stamp-free Unlimited copies (727 px JPG, ~167 KB). Dec 17 2026 image-weight pass: shown at ~54 px in
  // Big Chases / Top Chases, so they come through here with ?w= and are shrunk (see SMALL_WIDTHS).
  ["app.cardbroker.app", /^\/card-image\/unlimited\/\d{1,10}\.jpg$/],
  ["cardbit.cardbroker.app", /^\/card-image\/unlimited\/\d{1,10}\.jpg$/],
];
/** Widths a caller may ask for with ?w= (small tiles). Anything else gets the picture as is. */
const SMALL_WIDTHS = new Set([200, 400]);
const SMALL_CACHE_MAX = 400;
const smallCache = new Map<string, Uint8Array>();
type SharpFn = (input: Uint8Array) => { rotate(): ReturnType<SharpFn>; resize(o: { width: number; withoutEnlargement: boolean }): ReturnType<SharpFn>; webp(o: { quality: number }): ReturnType<SharpFn>; toBuffer(): Promise<Uint8Array> };
let sharpMod: Promise<SharpFn | null> | null = null;
const loadSharp = () => (sharpMod ??= import("sharp").then((m) => ((m as { default?: unknown }).default ?? m) as unknown as SharpFn).catch(() => null));

export function smallWidth(raw: string | null): number | null {
  const w = Number(raw);
  return SMALL_WIDTHS.has(w) ? w : null;
}

async function shrink(key: string, body: ArrayBuffer, width: number): Promise<Uint8Array | null> {
  const hit = smallCache.get(key);
  if (hit) return hit;
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    const out = await sharp(new Uint8Array(body)).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    if (smallCache.size >= SMALL_CACHE_MAX) smallCache.delete(smallCache.keys().next().value as string);
    smallCache.set(key, out);
    return out;
  } catch {
    return null;
  }
}
const MAX_BYTES = 5 * 1024 * 1024;

export function cardImageSource(raw: string | null): URL | null {
  if (!raw || raw.length > 300) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return null;
  return ALLOWED.some(([host, path]) => url.hostname === host && path.test(url.pathname)) ? url : null;
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  const params = new URL(request.url).searchParams;
  const source = cardImageSource(params.get("u"));
  if (!source) return new Response("Bad image", { status: 400 });
  const width = smallWidth(params.get("w"));
  const smallHeaders = { "Content-Type": "image/webp", "Cache-Control": "public, max-age=604800, immutable", "X-Content-Type-Options": "nosniff" };
  if (width) {
    const hit = smallCache.get(`${source.href}|${width}`);
    if (hit) return new Response(hit as unknown as BodyInit, { headers: smallHeaders });
  }
  // Booster boxes (Dec 15 2026): the box cut out of its white background (see site/core/box-cutout.server.ts). Never a card.
  // &auto=1 = the browser asks "is this a box?" before swapping the picture; 204 = no, keep the picture you have.
  let cut = params.get("cut") === "box";
  if (cut) {
    const auto = params.get("auto") === "1", id = tcgProductId(source.pathname);
    const kind = id ? await productKind(db, id).catch(() => null) : null;
    cut = mayCut(kind, auto);
    if (!cut && auto) return new Response(null, { status: 204, headers: { "Cache-Control": "public, max-age=600" } });
    if (cut && id && HAND_CUT.has(id)) return new Response(null, { status: 302, headers: { Location: `/site/img/sealed/${id}.webp`, "Cache-Control": "public, max-age=3600" } });
  }
  try {
    const upstream = await fetch(source, { redirect: "error", signal: AbortSignal.timeout(8000) });
    const type = upstream.headers.get("content-type") || "";
    if (!upstream.ok || !/^image\/(jpeg|png|webp)$/.test(type.split(";")[0].trim())) return new Response("Not found", { status: 404 });
    const body = await upstream.arrayBuffer();
    if (body.byteLength > MAX_BYTES) return new Response("Too large", { status: 413 });
    if (cut) {
      const out = await boxCutoutCached(source.href, body, params.get("v") === "3");
      if (out) return new Response(out as unknown as BodyInit, { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=604800, immutable", "X-Content-Type-Options": "nosniff" } });
    }
    if (width) {
      const out = await shrink(`${source.href}|${width}`, body, width);
      if (out) return new Response(out as unknown as BodyInit, { headers: smallHeaders });
    }
    return new Response(body, {
      headers: { "Content-Type": type, "Cache-Control": "public, max-age=604800, immutable", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new Response("Unavailable", { status: 502 });
  }
}
