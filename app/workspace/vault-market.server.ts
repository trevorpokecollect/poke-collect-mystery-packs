import { Prisma, PrismaClient } from "@prisma/client";
import db from "../db.server";
import { cachedPrinting, catalogMarketNow, marketChartHistory, printingConditions, readConditions } from "./market-chart.server";
import { createMarketStore, marketStoreOn } from "./market-store.server";
import { conditionPoint, isNearMint, japanesePlayed } from "./condition-market";
import { marketApproved } from "./market.server";

type MarketRow = { key: string; day: string; cents: number };
export type VaultSeries = Record<string, [string, number][]>;
let market: PrismaClient | undefined;

// TCGplayer Market (and Card Broker Market's history) is per printing, which is the Near Mint price. Near Mint copies
// use it; played copies (LP, MP, HP, DMG; in packs since Nov 30) use TCGplayer's median listing with shipping in their
// own condition (condition-market.ts, Trevor 2026-12-07).
export function marketPrintings(keys: string[]) {
  return [...new Set(keys)].flatMap((key) => {
    const match = /^(\d{1,10})\|(en|ja)\|([^|]+)\|([^|]+)$/.exec(key);
    if (!match || Number(match[1]) > 2147483647 || Number(match[1]) < 1)
      return [];
    return [
      {
        key,
        product: Number(match[1]),
        game: match[2] === "en" ? "pokemon" : "pokemon-japan",
        finish: match[3],
        condition: match[4],
      },
    ];
  });
}

// The caller supplies only printing keys derived from the signed customer's held copies.
// This connection reads the same Card and PricePoint tables as the Card Broker Market chart.
export async function vaultMarketHistory(
  keys: string[],
): Promise<VaultSeries | null> {
  if (!marketApproved())
    return null;
  const wanted = marketPrintings(keys);
  if (!wanted.length) return {};
  const nearMint = wanted.filter((w) => isNearMint(w.condition) || w.game === "pokemon-japan");
  const history = nearMint.length ? await printingHistory(nearMint.map(({ condition: _, ...p }) => p)) : {};
  if (!history) return null;
  const result: VaultSeries = {};
  const played: typeof wanted = [];
  for (const w of wanted) {
    const { condition, ...p } = w;
    const points = isNearMint(condition)
      ? history[p.key] ?? []
      : p.game === "pokemon-japan"
        ? japanesePlayed(condition, history[p.key] ?? [])
        : (played.push(w), []);
    if (points.length) result[p.key] = points;
  }
  if (played.length && marketStoreOn()) {
    const work = played.slice(0, 60);
    const rows = await store(work.map((w) => "conditions:" + printingId(w)), (id) => readConditions(work.find((w) => "conditions:" + printingId(w) === id)!));
    for (const w of work) {
      const points = conditionPoint(w.condition, rows.get("conditions:" + printingId(w)) ?? []);
      if (points.length) result[w.key] = points;
    }
    return result;
  }
  // English played copies: Card Broker's condition listings, 4 at a time and at most 60 printings per load (each is
  // cached an hour here and stored a day in Card Broker), so a big vault can't use up the Site API rate limit.
  let next = 0;
  const work = played.slice(0, 60);
  async function read() {
    while (next < work.length) {
      const { condition, ...p } = work[next++];
      const points = conditionPoint(condition, await printingConditions(p));
      if (points.length) result[p.key] = points;
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, work.length) }, read));
  return result;
}

// Every process shares these answers (market-store.server.ts).
const store = createMarketStore(db);
const printingId = (p: { product: number; game: string; finish: string }) => [p.product, p.game, p.finish].join("|");

async function storedHistory(wanted: Printing[]): Promise<VaultSeries> {
  const byId = new Map(wanted.map((p) => ["history:" + printingId(p), p]));
  const rows = await store([...byId.keys()], (id) => cachedPrinting(byId.get(id)!));
  const result: VaultSeries = {};
  for (const p of wanted) {
    const points = rows.get("history:" + printingId(p));
    if (points?.length) result[p.key] = points;
  }
  return result;
}

type Printing = Omit<ReturnType<typeof marketPrintings>[number], "condition">;

async function printingHistory(wanted: Printing[]): Promise<VaultSeries | null> {
  if (!process.env.CARDBIT_MARKET_DATABASE_URL) return marketStoreOn() ? storedHistory(wanted) : marketChartHistory(wanted);
  try {
    if (!market) {
      const url = new URL(process.env.CARDBIT_MARKET_DATABASE_URL);
      for (const [key, value] of Object.entries({
        connection_limit: "2",
        connect_timeout: "4",
        pool_timeout: "4",
        socket_timeout: "8",
      }))
        if (!url.searchParams.has(key)) url.searchParams.set(key, value);
      market = new PrismaClient({ datasourceUrl: url.toString() });
    }
    const rows = await market.$queryRaw<MarketRow[]>(Prisma.sql`
      WITH matches AS (
        SELECT w.key, c.id, count(*) OVER (PARTITION BY w.key) AS n
        FROM jsonb_to_recordset(${JSON.stringify(wanted)}::jsonb) AS w(key text, product int, game text, finish text)
        JOIN "Card" c ON c."tcgplayerId"=w.product AND c.game=w.game AND lower(c.printing)=w.finish
      )
      SELECT m.key, to_char(p.date,'YYYY-MM-DD') AS day, (p.market*100)::integer AS cents
      FROM matches m JOIN "PricePoint" p ON p."cardId"=m.id
      WHERE m.n=1 AND p.market>0 AND p.date BETWEEN (now() AT TIME ZONE 'UTC')::date-89 AND (now() AT TIME ZONE 'UTC')::date
      ORDER BY m.key, p.date`);
    const result: VaultSeries = {};
    for (const row of rows) (result[row.key] ??= []).push([row.day, row.cents]);
    const missing = wanted.filter((w) => !result[w.key]);
    if (missing.length) Object.assign(result, await catalogMarketNow(missing));
    return result;
  } catch {
    console.warn(
      "Cardbit Vault could not read the Card Broker Market history.",
    );
    return null;
  }
}
