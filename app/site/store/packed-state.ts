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
export type PackedCards = { v: number; groups: Card[]; order: number[]; ids: unknown[]; chance: unknown[] };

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
  const packed = { v: PACKED_VERSION, groups, order, ids, chance };
  cache.set(cards, packed);
  return packed;
}

/** Same expansion the storefront runs (kept here for tests). Key order matches the original: id first, chanceInPack in place. */
export function unpackCards(p: PackedCards): Card[] {
  return p.order.map((g, i) => ({ id: p.ids[i], ...p.groups[g], chanceInPack: p.chance[i] }));
}

type PackLike = Record<string, unknown> & { cards?: unknown; cardIds?: unknown };

/** The state with every pack's cards packed; the input (shared catalog objects) is never changed. */
export function packState<T extends { packs?: unknown }>(state: T): T {
  if (!state || !Array.isArray(state.packs)) return state;
  const packs = (state.packs as PackLike[]).map((p) => {
    if (!p || !Array.isArray(p.cards)) return p;
    const cards = p.cards as Card[];
    const ids = Array.isArray(p.cardIds) ? (p.cardIds as unknown[]) : null;
    // cardIds is always the cards' ids in order; if that ever stops being true, send it as is.
    const sameIds = ids != null && ids.length === cards.length && ids.every((id, i) => id === cards[i].id);
    const { cards: _c, cardIds: _ids, ...rest } = p;
    return { ...rest, ...(ids && !sameIds ? { cardIds: ids } : {}), cardsPacked: packCards(cards), cardIdsFromCards: sameIds };
  });
  return { ...state, packs };
}

/** ?packed=1 on the request. */
export const wantsPacked = (request: Request) => {
  try { return new URL(request.url).searchParams.get("packed") === "1"; } catch { return false; }
};
