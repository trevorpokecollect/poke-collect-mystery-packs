// All Cards search (Trevor, Dec 13 2026: "Is there a way for people to add cards to their Chase or want list that don't
// exist in pools or binders/vaults"). cardbit.com asks Card Broker's read-only catalog search
// (GET /internal/cardbit-catalog, same pairing secret Card Broker uses to call us) for any English or Japanese printing.
// A saved card gets a SiteCatalogRef row (name, set, number, printing, picture) keyed by its Want List key, so Want
// Lists, Looking For posts and alerts can show it even though Cardbit has never stocked it. Never prices.
import type { Prisma, PrismaClient } from "@prisma/client";
import { CARDBIT_SHOP } from "../core/internal-auth.server";
import { memo } from "../core/memo.server";
import { wantKeyParts } from "./wants.server";

type Db = PrismaClient | Prisma.TransactionClient;
export type CatalogHit = { key: string; name: string; set: string; number: string | null; finish: string; language: string; image: string | null; rarity: string | null; tcgplayerId: number | null };
type Raw = { name: string; setName: string; number: string | null; printing: string; language: string; rarity: string | null; tcgplayerId: number | null; image: string | null };
export type CatalogFetch = (path: string) => Promise<{ cards: Raw[] }>;

export class CatalogError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

/** The Want List key the storefront uses for this printing (4-part legacy key: language, set, number, printing). */
export const catalogKey = (c: { language: string; setName: string; number: string | null; name: string; printing: string }) =>
  JSON.stringify(wantKeyParts({ language: c.language, setName: c.setName, number: c.number, name: c.name, finish: c.printing }));

const brokerOrigin = (env: NodeJS.ProcessEnv) => (env.CARDBIT_BROKER_ORIGIN || "https://cardbit.cardbroker.app").replace(/\/$/, "");

/** Real call to Card Broker (4 s timeout). Throws CatalogError when the search is off or Card Broker can't answer. */
export function brokerFetch(env: NodeJS.ProcessEnv = process.env): CatalogFetch {
  return async (path) => {
    const key = env.CARDBIT_SITE_INTAKE_SECRET;
    if (!key || key.length < 32) throw new CatalogError("off", "Card search isn't available right now.", 503);
    const res = await fetch(brokerOrigin(env) + path, {
      headers: { Authorization: "Bearer " + key, "x-cardbit-shop": CARDBIT_SHOP, Accept: "application/json" },
      signal: AbortSignal.timeout(4000),
    }).catch(() => null);
    if (!res || !res.ok) throw new CatalogError("unavailable", "Card search is busy. Try again in a moment.", 503);
    return (await res.json()) as { cards: Raw[] };
  };
}

const hit = (r: Raw): CatalogHit => ({
  key: catalogKey(r),
  name: r.name,
  set: r.setName,
  number: r.number,
  finish: r.printing,
  language: r.language,
  image: r.image,
  rarity: r.rarity,
  tcgplayerId: r.tcgplayerId,
});

/** Search every printing in Card Broker's catalog. Words match name, number or set ("charizard base", "151 jp"). */
export async function searchCatalog(raw: unknown, fetcher: CatalogFetch = brokerFetch()) {
  const q = String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (q.length < 2) return { q, cards: [] as CatalogHit[] };
  const data = await memo(`catalog-search:${q.toLowerCase()}`, { ttlMs: 10 * 60_000 }, () => fetcher("/internal/cardbit-catalog?q=" + encodeURIComponent(q)));
  const seen = new Set<string>();
  const cards = data.cards.map(hit).filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)));
  return { q, cards };
}

/** Re-read one printing from Card Broker (never trust the browser's copy) and store its SiteCatalogRef. */
export async function resolveCatalogCard(db: Db, input: { tcgplayerId?: unknown; finish?: unknown }, fetcher: CatalogFetch = brokerFetch()) {
  const id = Number(input.tcgplayerId);
  if (!Number.isInteger(id) || id <= 0) throw new CatalogError("bad_card", "Choose a card.");
  const data = await memo(`catalog-tcg:${id}`, { ttlMs: 30 * 60_000 }, () => fetcher("/internal/cardbit-catalog?tcgplayerId=" + id));
  const finish = String(input.finish ?? "");
  const r = data.cards.find((c) => c.printing === finish) ?? (data.cards.length === 1 ? data.cards[0] : null);
  if (!r) throw new CatalogError("bad_card", "That card isn't in the catalog.", 404);
  const c = hit(r);
  await saveRef(db, c);
  return c;
}

export async function saveRef(db: Db, c: CatalogHit) {
  const data = { name: c.name.slice(0, 160), setName: c.set.slice(0, 160), number: c.number?.slice(0, 40) ?? null, finish: c.finish.slice(0, 60), language: c.language.slice(0, 30), image: c.image?.slice(0, 400) ?? null, tcgplayerId: c.tcgplayerId, rarity: c.rarity?.slice(0, 60) ?? null };
  await db.siteCatalogRef.upsert({ where: { cardKey: c.key }, create: { cardKey: c.key, ...data }, update: data });
}

/** Card identity for Want List keys: stored refs first, then any copy Cardbit ever had of that printing. */
export async function cardsForKeys(db: Db, keys: string[]) {
  const out = new Map<string, Omit<CatalogHit, "key">>();
  if (!keys.length) return out;
  const refs = await db.siteCatalogRef.findMany({ where: { cardKey: { in: keys } } });
  for (const r of refs) out.set(r.cardKey, { name: r.name, set: r.setName, number: r.number, finish: r.finish, language: r.language, image: r.image, rarity: r.rarity, tcgplayerId: r.tcgplayerId });
  const missing = keys.filter((k) => !out.has(k));
  for (const k of missing) {
    let p: unknown;
    try { p = JSON.parse(k); } catch { continue; }
    if (!Array.isArray(p) || p.length < 4) continue;
    // Key parts are normalized (lower case); look the printing up case-insensitively by number (or name) and check.
    const numberOrName = String(p[2]);
    const copies = await db.siteCopy.findMany({
      where: { OR: [{ number: { equals: numberOrName, mode: "insensitive" } }, { name: { equals: numberOrName, mode: "insensitive" } }] },
      select: { name: true, setName: true, number: true, finish: true, language: true, image: true, tcgplayerId: true },
      orderBy: { createdAt: "desc" },
      take: 60,
    });
    const c = copies.find((x) => JSON.stringify(wantKeyParts(x)) === JSON.stringify(p.slice(0, 4)) && (p.length < 5 || String(p[4]) === String(x.tcgplayerId ?? "")));
    if (c) out.set(k, { name: c.name, set: c.setName, number: c.number, finish: c.finish, language: c.language, image: c.image, rarity: null, tcgplayerId: c.tcgplayerId });
  }
  return out;
}
