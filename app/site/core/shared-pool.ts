/**
 * Shared pools (Trevor, Dec 13 2026): a pack with `poolOf` set holds no pool of its own. It draws from another pack's
 * pool, e.g. the single Sealed Pack Mystery draws one real sealed booster pack from the Booster Mystery Box pool.
 *
 * - The copies stay POOLED under the pool's own pack id, so each physical copy is reserved once: a copy the box
 *   draws is gone for the single and the other way round.
 * - Both products take the same pack lock (`site-pack:<pool id>`), so a box and a single can't claim the last copy
 *   at the same moment.
 * - The sharing pack's own `languages` (e.g. ["English"]) narrows which of the pool's copies it may draw.
 * - Restocks, tier cutoffs and Verified Shuffle pool versions belong to the pool's own pack only.
 */
import type { Prisma } from "@prisma/client";

export type PoolRef = { id: string; poolOf?: string | null; languages?: unknown };

/** The pack id whose pool this pack draws from (its own id unless it shares another pack's pool). */
export const poolIdOf = (p: PoolRef) => p.poolOf || p.id;

/** True when this pack draws from another pack's pool. */
export const sharesPool = (p: { poolOf?: string | null }) => Boolean(p.poolOf);

/** Languages a sharing pack may draw (empty = any). A pack with its own pool filters at restock time instead. */
export function sharedLanguages(p: PoolRef): string[] {
  if (!p.poolOf || !Array.isArray(p.languages)) return [];
  return p.languages.filter((x): x is string => typeof x === "string" && x.length > 0);
}

/** Prisma filter for the copies this pack can draw right now (pooled copies of its pool, narrowed for sharers). */
export function drawWhere(p: PoolRef): Prisma.SiteCopyWhereInput {
  const langs = sharedLanguages(p);
  return { packId: poolIdOf(p), status: "POOLED", ...(langs.length ? { language: { in: langs } } : {}) };
}

/** In-memory version of drawWhere for a list of pooled copies already loaded. */
export function drawable<T extends { packId: string | null; language?: string | null }>(p: PoolRef, pooled: readonly T[]): T[] {
  const id = poolIdOf(p);
  const langs = sharedLanguages(p);
  return pooled.filter((c) => c.packId === id && (!langs.length || langs.includes(c.language ?? "")));
}
