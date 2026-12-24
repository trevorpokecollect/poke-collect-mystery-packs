// Card Broker → site price feed. Card Broker owns retail prices and buyback offers.
// POST {prices:[{game, setName, number, finish, language, tcgplayerId?, condition, priceBits|null, buybackBits|null}]} (≤1000)
// tcgplayerId picks the exact TCGplayer product (a Pokémon Center stamped promo shares set, number and finish with the
// regular one); without it the price applies to copies received without a product id.
// → {updated, skipped:[{index, error}]}. Same auth as intake. Printings with no site copies are
// still stored, so a price is ready when the first copy arrives.
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { IntakeRejected, applyBrokerPrice, intakePrice, priceKey, printingKey } from "../site/core/stock.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !cardBrokerAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 512_000) return Response.json({ error: "Too large." }, { status: 413 });
  let body: { prices?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  if (!Array.isArray(body.prices) || body.prices.length > 1000) return Response.json({ error: "Send 1 to 1000 prices." }, { status: 422 });
  let updated = 0;
  const skipped: { index: number; error: string }[] = [];
  // Validate every row first (same rules and skip reasons as before); a repeated key keeps its last price.
  const wanted = new Map<string, { retailBits: number | null; buybackBits: number | null }>();
  for (const [index, p] of (body.prices as Record<string, unknown>[]).entries()) {
    try {
      const str = (k: string) => {
        const v = p?.[k];
        if (typeof v !== "string" || !v.trim() || v.length > 350) throw new IntakeRejected(`Missing ${k}.`, 422);
        return v;
      };
      const tcg = p?.tcgplayerId;
      if (tcg != null && (!Number.isSafeInteger(tcg) || (tcg as number) < 1)) throw new IntakeRejected("Invalid tcgplayerId.", 422);
      // Japanese vintage cards have no collector number: allowed with a product id, as on intake (Dec 24 2026: every price
      // update for them was refused, so they kept the price they were listed at).
      const number = p?.number === "" && tcg != null && p?.game === "pokemon-japan" ? "" : str("number");
      const id = { game: str("game"), setName: str("setName"), number, finish: str("finish"), language: str("language"), tcgplayerId: (tcg as number | null | undefined) ?? null };
      const price = intakePrice(p);
      if (!price) throw new IntakeRejected("Missing priceBits/buybackBits.", 422);
      wanted.set(priceKey(printingKey(id), str("condition")), price);
      updated++;
    } catch (e) {
      if (e instanceof IntakeRejected) skipped.push({ index, error: e.message });
      else throw e;
    }
  }
  // Dec 6 2026: 1,000 one-by-one upserts took 13-28 s and Card Broker gives up at 30 s ("prices could not be updated").
  // Most prices don't change between refreshes, so write only the changed ones and mark the rest checked in one query
  // (updatedAt still moves, so the stock desk's "price updated" time keeps meaning "last confirmed by Card Broker").
  const keys = [...wanted.keys()];
  const current = new Map(
    (keys.length ? await db.sitePrice.findMany({ where: { printingKey: { in: keys } }, select: { printingKey: true, retailBits: true, buybackBits: true, source: true } }) : []).map((r) => [r.printingKey, r]),
  );
  const same: string[] = [];
  for (const [key, price] of wanted) {
    const now = current.get(key);
    if (now && now.source === "cardbroker" && now.retailBits === price.retailBits && now.buybackBits === price.buybackBits) same.push(key);
    else await applyBrokerPrice(db, key, price);
  }
  if (same.length) await db.sitePrice.updateMany({ where: { printingKey: { in: same } }, data: { source: "cardbroker" } });
  return Response.json({ updated, skipped });
}
