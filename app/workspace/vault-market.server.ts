import { Prisma, PrismaClient } from "@prisma/client";
import { catalogMarketNow, marketChartHistory, printingConditions } from "./market-chart.server";
import { conditionShare, scaleHistory } from "./condition-market";
import { marketApproved } from "./market.server";

type MarketRow = { key: string; day: string; cents: number };
export type VaultSeries = Record<string, [string, number][]>;
let market: PrismaClient | undefined;

// TCGplayer Market (and Card Broker Market's history) is per printing, not per condition, so every held condition
// (NM, LP, MP, HP, DMG; played cards are in packs since Nov 30) is matched to its printing's market, then scaled to
// the held condition (condition-market.ts, Trevor 2026-12-07).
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
  const printings = wanted.map(({ condition: _, ...p }) => p);
  const history = await printingHistory(printings);
  if (!history) return null;
  // Each held condition's share of its printing's market (Near Mint copies keep the full market).
  const result: VaultSeries = {};
  await Promise.all(
    wanted.map(async ({ condition, ...p }) => {
      const points = history[p.key];
      if (!points?.length) return;
      const share = /^near mint$/i.test(condition) ? 1 : conditionShare(condition, p.game, await printingConditions(p));
      result[p.key] = scaleHistory(points, share);
    }),
  );
  return result;
}

type Printing = Omit<ReturnType<typeof marketPrintings>[number], "condition">;

async function printingHistory(wanted: Printing[]): Promise<VaultSeries | null> {
  if (!process.env.CARDBIT_MARKET_DATABASE_URL) return marketChartHistory(wanted);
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
