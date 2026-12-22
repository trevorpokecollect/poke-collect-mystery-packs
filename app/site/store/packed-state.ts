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

/**
 * Shared card bodies (v2, Dec 18 2026, Trevor: "why do the new packs add more page weight than the two packs leaving?").
 * Shared-pool packs (Crown, Sapphire, Pixel) list the same copies their source packs (Gold, Wildcard, Booster, Japanese)
 * already list, so v1 sent ~1,700 card bodies twice. With ?packed=2 the state carries ONE table of card bodies for every
 * pack (`cardBodies`), and each pack sends, per copy in order: which body, its id, its chanceInPack and its tier (the
 * only card field that differs between packs: each pack's own tier cutoffs). cardbit-site-store.js rebuilds the exact
 * same `cards` / `cardIds`. ?packed=1 (pages open from before this deploy) keeps getting v1.
 */
export const SHARED_VERSION = 2;
type PackPrep = { keys: string[]; bodies: Card[]; ids: unknown[]; chance: unknown[]; tiers: unknown[] };
const prepCache = new WeakMap<object, PackPrep>();
function prep(cards: readonly Card[]): PackPrep {
  const hit = prepCache.get(cards);
  if (hit) return hit;
  const out: PackPrep = { keys: [], bodies: [], ids: [], chance: [], tiers: [] };
  for (const c of cards) {
    const { id, chanceInPack, tier, ...body } = c;
    out.keys.push(JSON.stringify(body)); out.bodies.push(body); out.ids.push(id); out.chance.push(chanceInPack); out.tiers.push(tier);
  }
  prepCache.set(cards, out);
  return out;
}

export type SharedPacked = { v: number; order: number[]; ids: unknown[]; chance: unknown[]; tierNames: unknown[]; tier: number[] };

/** The state with one shared table of card bodies for all packs; the input (shared catalog objects) is never changed. */
export function packStateShared<T extends { packs?: unknown }>(state: T): T & { cardBodies?: Card[] } {
  if (!state || !Array.isArray(state.packs)) return state;
  const bodies: Card[] = [], index = new Map<string, number>();
  const packs = (state.packs as PackLike[]).map((p) => {
    if (!p || !Array.isArray(p.cards)) return p;
    const cards = p.cards as Card[];
    const ids = Array.isArray(p.cardIds) ? (p.cardIds as unknown[]) : null;
    const sameIds = ids != null && ids.length === cards.length && ids.every((id, i) => id === cards[i].id);
    const k = prep(cards);
    const order: number[] = [], tierNames: unknown[] = [], tier: number[] = [], tierIndex = new Map<unknown, number>();
    for (let i = 0; i < k.keys.length; i++) {
      let g = index.get(k.keys[i]);
      if (g === undefined) { g = bodies.length; bodies.push(k.bodies[i]); index.set(k.keys[i], g); }
      order.push(g);
      let t = tierIndex.get(k.tiers[i]);
      if (t === undefined) { t = tierNames.length; tierNames.push(k.tiers[i]); tierIndex.set(k.tiers[i], t); }
      tier.push(t);
    }
    const { cards: _c, cardIds: _ids, ...rest } = p;
    const cardsShared: SharedPacked = { v: SHARED_VERSION, order, ids: k.ids, chance: k.chance, tierNames, tier };
    return { ...rest, ...(ids && !sameIds ? { cardIds: ids } : {}), cardsShared, cardIdsFromCards: sameIds };
  });
  return { ...state, packs, cardBodies: bodies };
}

/** Same expansion the storefront runs (tests). A tier of undefined stays absent, like the original card. */
export function unpackShared(bodies: Card[], k: SharedPacked): Card[] {
  return k.order.map((g, i) => {
    const t = k.tierNames[k.tier[i]];
    return { id: k.ids[i], ...bodies[g], ...(t === undefined ? {} : { tier: t }), chanceInPack: k.chance[i] };
  });
}

/** ?packed=1 or ?packed=2 on the request (0 = full shape). */
export const packedVersion = (request: Request): 0 | 1 | 2 => {
  try { const v = new URL(request.url).searchParams.get("packed"); return v === "2" || v === "3" ? 2 : v === "1" ? 1 : 0; } catch { return 0; }
};
export const wantsPacked = (request: Request) => packedVersion(request) > 0;
/**
 * Kept catalog (Dec 21 2026, Trevor: "We need to ensure the entire process is fast"): a paid opening or Sell Back used to
 * wait while the whole shop (~4.6 MB: every pool, odds and single) was rebuilt, packed, compressed and parsed again on the
 * phone before the pack could open. A page that already holds the shop asks with ?packed=3; the reply then carries only
 * this customer's part, marked `catalogKept`, and cardbit-site-store.js puts the shop it holds back in, then loads the
 * new pools a few seconds later. Only for actions that never change Card Shop singles. SITE_KEEP_CATALOG=off = full replies.
 */
const KEEPS_CATALOG = new Set(["open", "open-many", "reveal", "present-pick", "welcome-open", "topup-spin-open", "buyback", "buyback-many", "want-add", "want-remove"]);
export function keepsCatalog(request: Request, action: unknown, env: NodeJS.ProcessEnv = process.env) {
  if (String(env.SITE_KEEP_CATALOG ?? "").trim().toLowerCase() === "off") return false;
  if (typeof action !== "string" || !KEEPS_CATALOG.has(action)) return false;
  try { return new URL(request.url).searchParams.get("packed") === "3"; } catch { return false; }
}
export const withoutCatalog = <T extends { packs?: unknown; singles?: unknown }>(state: T) => ({ ...state, packs: null, singles: null, catalogKept: true });

/** The state in the shape the request asked for. */
export function stateFor<T extends { packs?: unknown }>(request: Request, state: T): T {
  const v = packedVersion(request);
  return v === 2 ? packStateShared(state) : v === 1 ? packState(state) : state;
}
