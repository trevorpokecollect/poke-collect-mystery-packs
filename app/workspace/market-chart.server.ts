import { UNSAFE_decodeViaTurboStream as decode } from "react-router";
import { site } from "./sources.server";
import type { ConditionRow } from "./condition-market";

export type Printing = { key: string; product: number; game: string; finish: string };
type Prices = [string, number][];
type CatalogCard = {
  id: string;
  game: string;
  printing: string;
  tcgplayerId: number;
  name: string;
  number: string | null;
  set: { name: string } | null;
  // Present when the Site API key has market:read: the catalog's current TCG API market for this printing.
  market?: { market: string | null; fetchedAt: string | null } | null;
  // With conditions=1 and market:read: tcgapi's TCGplayer listings per condition (English cards only).
  conditions?: ConditionRow[] | null;
};
type ChartData = {
  card: { id: string; game: string; printing: string };
  rows: unknown[];
};

const cache = new Map<string, { expires: number; data: Promise<Prices> }>();

const validId = (id: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(id);

function tcgImageId(image: string | null) {
  if (!image) return null;
  try {
    const url = new URL(image);
    if (
      url.hostname === "tcgplayer-cdn.tcgplayer.com" ||
      url.hostname === "product-images.tcgplayer.com"
    )
      return url.pathname.match(
        /\/(\d+)(?:_in_\d+x\d+)?\.(?:jpg|png|webp)$/i,
      )?.[1];
  } catch {
    /* Unrecognized image source. */
  }
  return null;
}

async function marketRoute<T>(path: string, route: string): Promise<T | null> {
  const url = new URL(path, "https://www.cardbroker.app/market/");
  url.pathname += ".data";
  const response = await fetch(url.toString(), {
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
  if (response.status === 404) return null;
  if (!response.ok || !response.body) throw Error("Market chart unavailable");
  const { value } = await decode(response.body, globalThis);
  return (
    (value as Record<string, { data?: T }>)?.["routes/" + route]?.data ?? null
  );
}

type MarketSet = { id: string; name: string; game: string };
type SetPrinting = {
  number: string | null;
  printing: string;
  imageUrl: string | null;
  market: string | null;
};

export const setPrintingKey = (
  set: string,
  product: string,
  number: string,
  finish: string,
) => JSON.stringify([set, product, number, finish.trim().toLowerCase()]);

// Read the same set index shown on Card Broker Market, once per requested set.
export async function japaneseSetMarkets(names: Set<string>) {
  const prices = new Map<string, string | null>();
  if (!names.size) return prices;
  const index = await marketRoute<{ game: string; sets: MarketSet[] }>(
    "sets?game=pokemon-japan",
    "sets",
  );
  if (index?.game !== "pokemon-japan")
    throw Error("Japanese Market set index unavailable.");
  for (const name of names) {
    const matches = index.sets.filter((s) => s.name === name && validId(s.id));
    if (matches.length !== 1) continue;
    const { id } = matches[0];
    const detail = await marketRoute<{ set: MarketSet; cards: SetPrinting[] }>(
      "sets/" + id,
      "set",
    );
    if (
      detail?.set.id !== id ||
      detail.set.game !== "pokemon-japan" ||
      detail.set.name !== name
    )
      continue;
    for (const card of detail.cards) {
      const product = tcgImageId(card.imageUrl);
      if (!product || !card.number || !card.printing) continue;
      const key = setPrintingKey(name, product, card.number, card.printing);
      prices.set(key, prices.has(key) ? null : card.market);
    }
  }
  return prices;
}

const conditionCache = new Map<string, { expires: number; data: Promise<ConditionRow[]> }>();
/**
 * Card Broker's per-condition TCGplayer listings for this printing (conditions=1; empty for Japanese cards or when
 * Card Broker sends none). Asked only for played copies, once per printing an hour.
 */
export async function printingConditions(p: Printing): Promise<ConditionRow[]> {
  try {
    return (await readConditions(p)) ?? [];
  } catch {
    return [];
  }
}

/** The same read for the shared store: null while Card Broker has asked us to wait, and a failed read throws. */
export async function readConditions(p: Printing): Promise<ConditionRow[] | null> {
  const id = [p.product, p.game, p.finish].join("|");
  const item = conditionCache.get(id);
  if (item && item.expires > Date.now()) return item.data;
  if (Date.now() < pausedUntil) return null;
  if (conditionCache.size >= 4096) conditionCache.delete(conditionCache.keys().next().value!);
  const data = catalogCard(p, true).then((card) => (Array.isArray(card?.conditions) ? card.conditions : []));
  conditionCache.set(id, { expires: Date.now() + 3600000, data });
  try {
    return await data;
  } catch (error) {
    if (conditionCache.get(id)?.data === data) conditionCache.delete(id);
    if (rateLimited(error)) pause(error);
    throw error;
  }
}

// The one Site API catalog row for this exact product, game and printing, or null when missing or ambiguous.
async function catalogCard(p: Printing, conditions = false) {
  const params = new URLSearchParams({
    game: p.game,
    tcgplayerId: String(p.product),
    limit: "200",
  });
  if (conditions) params.set("conditions", "1");
  const catalog = await site<{ items: CatalogCard[]; nextCursor?: string }>(
    "cards",
    params,
  );
  const matches = catalog.items.filter(
    (c) =>
      c.tcgplayerId === p.product &&
      c.game === p.game &&
      c.printing.toLowerCase() === p.finish,
  );
  if (matches.length !== 1 || catalog.nextCursor) return null;
  return validId(matches[0].id) ? matches[0] : null;
}

async function loadPrinting(p: Printing): Promise<Prices> {
  const card = await catalogCard(p);
  if (!card) return [];
  const history = await chartRows(p, card);
  // Card Broker Market has no daily history for some printings (new sets such as ME06 Delta Reign, and many
  // Japanese cards). Fall back to the catalog's current market for this exact printing as one dated point.
  return history.length ? history : catalogPoint(card);
}

const DAY = 86400000;
// The catalog's current market is used only when it was fetched within the last 14 days.
export function catalogPoint(card: Pick<CatalogCard, "market">, now = Date.now()): Prices {
  const value = Number(card.market?.market),
    at = Date.parse(card.market?.fetchedAt ?? "");
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(at) || at > now + DAY || at < now - 14 * DAY)
    return [];
  return [[new Date(at).toISOString().slice(0, 10), Math.round(value * 100)]];
}

async function chartRows(p: Printing, card: CatalogCard): Promise<Prices> {
  let id = card.id;
  let chart = await marketRoute<ChartData>("card/" + id, "card");
  // Some historical Market imports used the original catalog's IDs. Resolve
  // those copies by exact TCGplayer image ID, set, number, name and finish.
  if (!chart && card.number && card.set && card.name) {
    const query = new URLSearchParams({
      q:
        card.name.replace(/\s*-?\s*#?[a-z]*\d+\/[^ ]+$/i, "").trim() +
        " " +
        card.number,
    });
    const search = await marketRoute<{
      cards: (CatalogCard & { imageUrl: string | null })[];
    }>("search?" + query, "search");
    const alternatives = search?.cards?.filter(
      (c) =>
        validId(c.id) &&
        c.number === card.number &&
        c.name === card.name &&
        c.set?.name === card.set?.name &&
        c.printing.toLowerCase() === p.finish &&
        tcgImageId(c.imageUrl) === String(p.product),
    );
    if (alternatives?.length !== 1 || alternatives[0].id === id) return [];
    id = alternatives[0].id;
    chart = await marketRoute<ChartData>("card/" + id, "card");
  }
  if (
    chart?.card?.id !== id ||
    chart.card.game !== p.game ||
    chart.card.printing.toLowerCase() !== p.finish ||
    !Array.isArray(chart.rows)
  )
    return [];
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.parse(end) - 89 * 86400000)
    .toISOString()
    .slice(0, 10);
  return chart.rows.flatMap((row): Prices => {
    if (!Array.isArray(row)) return [];
    const [day, market] = row;
    if (
      typeof day !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      day < start ||
      day > end ||
      typeof market !== "number" ||
      !Number.isFinite(market) ||
      market <= 0
    )
      return [];
    return [[day, Math.round(market * 100)]];
  });
}

// Card Broker's Site API rate-limits catalog reads (429). Vault charts asked for every held printing at once, six at a
// time, from five copies, so a busy minute turned into dozens of 429s and charts missing cards (Dec 14 2026). After a
// 429 every copy of this process waits (Retry-After, else 30 s) and charts use the last good answer meanwhile.
let pausedUntil = 0;
export const chartPause = { until: () => pausedUntil, reset: () => { pausedUntil = 0; } };
const rateLimited = (e: unknown) => (e as { status?: number } | null)?.status === 429;

function pause(error: unknown) {
  const wait = Math.min(300, Math.max(30, Number((error as { retryAfter?: number }).retryAfter) || 0));
  pausedUntil = Math.max(pausedUntil, Date.now() + wait * 1000);
}

export async function cachedPrinting(p: Printing) {
  // One entry per printing: held copies in different conditions share the printing's market.
  const id = [p.product, p.game, p.finish].join("|");
  const item = cache.get(id);
  if (item && item.expires > Date.now()) return item.data;
  // While paused, a stale answer (kept past its hour) beats none; with none, skip this printing for now.
  if (Date.now() < pausedUntil) return item ? item.data : null;
  if (cache.size >= 4096) cache.delete(cache.keys().next().value!);
  const data = loadPrinting(p);
  cache.set(id, { expires: Date.now() + 3600000, data });
  try {
    return await data;
  } catch (error) {
    if (cache.get(id)?.data === data) {
      // Keep the last good answer (as stale) instead of a failed one.
      if (item) cache.set(id, { expires: 0, data: item.data });
      else cache.delete(id);
    }
    if (rateLimited(error)) {
      pause(error);
      if (item) return item.data;
    }
    throw error;
  }
}

export async function marketChartHistory(prints: Printing[]) {
  const history: Record<string, Prices> = {};
  let next = 0,
    errors = 0,
    skipped = 0;
  async function read() {
    while (next < prints.length) {
      const p = prints[next++];
      try {
        const prices = await cachedPrinting(p);
        if (prices === null) skipped++;
        else if (prices.length) history[p.key] = prices;
      } catch (e) {
        if (rateLimited(e)) skipped++;
        else errors++;
      }
    }
  }
  // Three at a time (was six): fewer bursts against Card Broker's rate limit.
  await Promise.all(Array.from({ length: Math.min(3, prints.length) }, read));
  if (errors)
    console.warn(
      "Cardbit Market chart read failures:",
      errors,
      "of",
      prints.length,
    );
  if (skipped)
    console.info("Cardbit Market chart: Card Broker busy, skipped", skipped, "of", prints.length, "for now");
  return history;
}

// For the optional Market database path: printings it could not price get the catalog's current market.
export async function catalogMarketNow(prints: Printing[]) {
  const out: Record<string, Prices> = {};
  for (const p of prints.slice(0, 200)) {
    try {
      const card = await catalogCard(p);
      const point = card ? catalogPoint(card) : [];
      if (point.length) out[p.key] = point;
    } catch {
      /* Leave this printing unmatched. */
    }
  }
  return out;
}
