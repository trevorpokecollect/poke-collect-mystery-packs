// Sale pulls get no Sell Back extras (Trevor, Dec 13 2026). A card or sealed pack drawn from a pack bought at a Pack Sale
// price (SiteEvent kind pack_sale, app/site/engage/events.server.ts) sells back at the normal offer only: no Pack Pass
// Ultimate +3% and no Sell Back Bonus. "Bought at a sale price" = its current opening is a paid opening of the sale's pack
// made while that sale ran. A copy sold back and pulled again later belongs to its new opening, so the rule follows the
// latest pull. Gift Packs opened after the sale ended are not caught (rare; the gift itself was bought at the sale price).
import type { Prisma, PrismaClient } from "@prisma/client";
import { memo } from "../core/memo.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Window = { packId: string; startsAt: Date; endsAt: Date };

/** Every Pack Sale window there has ever been (a handful of rows). Cached 30 s; `fresh` skips the cache (money paths). */
async function saleWindows(db: Db, fresh = false): Promise<Window[]> {
  const load = async () =>
    (await db.siteEvent.findMany({ where: { kind: "pack_sale", packId: { not: null } }, select: { packId: true, startsAt: true, endsAt: true } })).map((r) => ({
      packId: r.packId!,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
    }));
  return fresh ? load() : memo("store/pack-sale-windows", { ttlMs: 30_000, maxStaleMs: 120_000 }, load);
}

export const inSale = (wins: Window[], o: { packId: string; createdAt: Date; demo: boolean; priceBits: number }) =>
  !o.demo && o.priceBits > 0 && wins.some((w) => w.packId === o.packId && o.createdAt >= w.startsAt && o.createdAt < w.endsAt);

/** Copy ids (of those given) pulled from a pack bought at a Pack Sale price. */
export async function saleCopyIds(db: Db, copies: { id: string; openingId: string | null }[], fresh = false): Promise<Set<string>> {
  const out = new Set<string>();
  const withOpening = copies.filter((c) => c.openingId);
  if (!withOpening.length) return out;
  const wins = await saleWindows(db, fresh);
  if (!wins.length) return out;
  const ids = [...new Set(withOpening.map((c) => c.openingId!))];
  const openings = await db.siteOpening.findMany({
    where: { id: { in: ids }, packId: { in: [...new Set(wins.map((w) => w.packId))] } },
    select: { id: true, packId: true, createdAt: true, demo: true, priceBits: true },
  });
  const sale = new Set(openings.filter((o) => inSale(wins, o)).map((o) => o.id));
  for (const c of withOpening) if (sale.has(c.openingId!)) out.add(c.id);
  return out;
}
