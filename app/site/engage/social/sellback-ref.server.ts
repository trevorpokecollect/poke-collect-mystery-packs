import type { Prisma, PrismaClient } from "@prisma/client";
import { priceKey } from "../../core/stock.server";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

/**
 * Cardbit's current standard Sell Back offer (Cardbits) per copy, as a value reference on trade sheets (Trevor, Dec 1
 * 2026: "include the buyback prices on the trade sheets so people have reference of value when trading"). Same base
 * offer the vault uses, without any Pack Pass bonus so both sides see the same number. null = no current offer (or
 * an offer above the selling price, which the vault refuses too). Never retail or market values.
 */
export async function sellBackOffers(db: Db | Tx, copies: { id: string; printingKey: string; condition: string; retailBits: number | null }[]) {
  const keys = [...new Set(copies.map((c) => priceKey(c.printingKey, c.condition)))];
  const prices = new Map((keys.length ? await db.sitePrice.findMany({ where: { printingKey: { in: keys } }, select: { printingKey: true, retailBits: true, buybackBits: true } }) : []).map((r) => [r.printingKey, r]));
  const out = new Map<string, number | null>();
  for (const c of copies) {
    const p = prices.get(priceKey(c.printingKey, c.condition));
    const base = p?.buybackBits ?? null;
    const retail = c.retailBits ?? p?.retailBits ?? null;
    out.set(c.id, base && base > 0 && !(retail != null && base > retail) ? base : null);
  }
  return out;
}
