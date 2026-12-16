import { createHash } from "node:crypto";

/**
 * Packed pack cards (Dec 14 2026 "site feels slow tonight"): /api/store/state had grown to ~4.3 MB of JSON, 2.2 MB of it
 * the Booster Mystery Box listing 3,355 sealed packs that are copies of only ~50 products, each copy repeating the same
 * name, set, photos and prices. Every page load downloaded and parsed it (phones felt it most).
 *
 * When the storefront asks with ?packed=1, each pack's `cards` is sent as the distinct card bodies once plus, per copy
 * in the original order, which body it uses, its id and its chanceInPack; `cardIds` (the same ids) is dropped.
 * cardbit-site-store.js expands it back to the exact same `cards` / `cardIds` before anything else reads the state.
 * Callers that don't ask (iPhone app hand-off, older pages open during a deploy) keep the full shape.
 */
export const PACKED_VERSION = 1;

type Card = Record<string, unknown> & { id?: unknown; chanceInPack?: unknown };
export type PackedCards = { v: number; t?: string; groups: Card[]; order: number[]; ids: unknown[]; chance: unknown[] };
/** "Unchanged, reuse the copy you have" (see packState). */
export type SameCards = { v: number; t: string; same: 1 };

// The catalog's card arrays are shared for a few seconds across every visitor (shopCatalog memo), so pack each once.
const cache = new WeakMap<object, PackedCards>();

export function packCards(cards: readonly Card[]): PackedCards {
  const hit = cache.get(cards);
  if (hit) return hit;
  const groups: Card[] = [], index = new Map<string, number>();
  const order: number[] = [], ids: unknown[] = [], chance: unknown[] = [];
  for (const c of cards) {
    const { id, chanceInPack, ...body } = c;
    const key = JSON.stringify(body);
    let g = index.get(key);
    if (g === undefined) { g = groups.length; groups.push(body); index.set(key, g); }
    order.push(g); ids.push(id); chance.push(chanceInPack);
  }
  const body = { groups, order, ids, chance };
  // t: content tag of this pool (Dec 16 2026 phone speed). The storefront sends back the tags it already holds and gets
  // {v, t, same: 1} for unchanged pools instead of the whole pool again.
  const t = createHash("sha1").update(JSON.stringify(body)).digest("base64url").slice(0, 16);
  const packed = { v: PACKED_VERSION, t, ...body };
  cache.set(cards, packed);
  return packed;
}

/** Same expansion the storefront runs (kept here for tests). Key order matches the original: id first, chanceInPack in place. */
export function unpackCards(p: PackedCards): Card[] {
  return p.order.map((g, i) => ({ id: p.ids[i], ...p.groups[g], chanceInPack: p.chance[i] }));
}

type PackLike = Record<string, unknown> & { cards?: unknown; cardIds?: unknown };

/** The state with every pack's cards packed; the input (shared catalog objects) is never changed.
 *  have: pack id -> pool tag the storefront already holds (X-Cb-Have header). A pack whose pool still has that tag is sent
 *  as {v, t, same: 1}; the storefront puts its own copy back before anything reads the state (cardbit-site-store.js). */
export function packState<T extends { packs?: unknown }>(state: T, have?: Map<string, string> | null): T {
  if (!state || !Array.isArray(state.packs)) return state;
  const packs = (state.packs as PackLike[]).map((p) => {
    if (!p || !Array.isArray(p.cards)) return p;
    const cards = p.cards as Card[];
    const ids = Array.isArray(p.cardIds) ? (p.cardIds as unknown[]) : null;
    // cardIds is always the cards' ids in order; if that ever stops being true, send it as is.
    const sameIds = ids != null && ids.length === cards.length && ids.every((id, i) => id === cards[i].id);
    const { cards: _c, cardIds: _ids, ...rest } = p;
    const packed = packCards(cards);
    const same = have && have.size && have.get(String(p.id)) === packed.t;
    const cardsPacked: PackedCards | SameCards = same ? { v: PACKED_VERSION, t: packed.t as string, same: 1 } : packed;
    return { ...rest, ...(ids && !sameIds ? { cardIds: ids } : {}), cardsPacked, cardIdsFromCards: sameIds };
  });
  return { ...state, packs };
}

/** X-Cb-Have: "packId:tag,packId:tag" (only read along with ?packed=1). Bounded; anything odd is ignored. */
export function heldPools(request: Request): Map<string, string> | null {
  const raw = request.headers.get("x-cb-have");
  if (!raw || raw.length > 8000) return null;
  const out = new Map<string, string>();
  for (const part of raw.split(",")) {
    const at = part.lastIndexOf(":");
    if (at <= 0) continue;
    const id = part.slice(0, at).trim(), t = part.slice(at + 1).trim();
    if (id.length <= 80 && /^[A-Za-z0-9_-]{16}$/.test(t)) out.set(id, t);
    if (out.size >= 200) break;
  }
  return out.size ? out : null;
}

/** packState for a request: packed (and unchanged pools stubbed) only when it asked with ?packed=1. */
export const packFor = <T extends { packs?: unknown }>(request: Request, state: T): T => (wantsPacked(request) ? packState(state, heldPools(request)) : state);

/** ?packed=1 on the request. */
export const wantsPacked = (request: Request) => {
  try { return new URL(request.url).searchParams.get("packed") === "1"; } catch { return false; }
};
